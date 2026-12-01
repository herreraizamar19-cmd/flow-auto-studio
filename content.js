
let running = false;
let paused = false;
let stopped = false;

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function findPromptBox() {
  return document.querySelector(
    'textarea[placeholder*="crear"],' +
    'textarea[placeholder*="Crear"],' +
    '[contenteditable="true"][data-placeholder*="crear"],' +
    '[contenteditable="true"][role="textbox"]'
  );
}

function getPromptText() {
  return findPromptBox();
}

function setPrompt(element, value) {
  element.focus();

  if (element.tagName === "TEXTAREA") {
    const setter = Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value"
    ).set;

    setter.call(element, value);
  } else {
    element.textContent = value;
  }

  element.dispatchEvent(new InputEvent("input", {
    bubbles: true,
    inputType: "insertText",
    data: value
  }));

  element.dispatchEvent(new Event("change", {
    bubbles: true
  }));
}

function imageFromDataURL(dataURL) {
  const parts = dataURL.split(",");
  const mime = parts[0].match(/:(.*?);/)[1];
  const binary = atob(parts[1]);

  const bytes = new Uint8Array(binary.length);

  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }

  return new File([bytes], "referencia.jpg", {
    type: mime
  });
}

async function attachReference(dataURL) {
  const file = imageFromDataURL(dataURL);

  let input = [...document.querySelectorAll('input[type="file"]')]
    .find(el => !el.disabled &&
      (!el.accept || /image|\*/i.test(el.accept)));

  if (!input) {
    const plus = [...document.querySelectorAll("button")]
      .find(b => /añadir|agregar|add|adjuntar/i.test(
        (b.getAttribute("aria-label") || "") + " " +
        (b.title || "")
      ));

    if (plus) {
      plus.click();
      await sleep(700);
    }

    const upload = [...document.querySelectorAll("button,[role='menuitem']")]
      .find(el => /subir contenido|upload/i.test(el.innerText || ""));

    if (upload) {
      upload.click();
      await sleep(700);
    }

    input = [...document.querySelectorAll('input[type="file"]')]
      .find(el => !el.disabled &&
        (!el.accept || /image|\*/i.test(el.accept)));
  }

  if (!input) {
    throw new Error(
      "No se encontró el selector de imágenes de Google Flow."
    );
  }

  const transfer = new DataTransfer();
  transfer.items.add(file);

  input.files = transfer.files;

  input.dispatchEvent(new Event("input", {
    bubbles: true
  }));

  input.dispatchEvent(new Event("change", {
    bubbles: true
  }));

  await sleep(2500);
}

function findGenerateButton(prompt) {
  let parent = prompt;

  for (let i = 0; i < 7 && parent; i++) {
    const buttons = [...parent.querySelectorAll("button")]
      .filter(b => !b.disabled && b.offsetWidth > 0);

    if (buttons.length) {
      return buttons[buttons.length - 1];
    }

    parent = parent.parentElement;
  }

  return null;
}

async function waitUntilReady() {
  let seconds = 0;

  while (seconds < 180) {
    if (stopped) return false;

    while (paused && !stopped) {
      await sleep(500);
    }

    const busy = document.querySelector(
      '[aria-busy="true"], [role="progressbar"]'
    );

    const busyText = /generando|creando imagen|processing|generating/i
      .test(document.body.innerText);

    if (!busy && !busyText && seconds >= 30) {
      return true;
    }

    await sleep(1000);
    seconds++;
  }

  throw new Error(
    "No se pudo confirmar que terminó la generación."
  );
}

async function notifyProgress(current, total, status) {
  chrome.runtime.sendMessage({
    action: "GENERATION_PROGRESS",
    current,
    total,
    status
  }).catch(() => {});
}

async function generateScenes(data) {
  if (running) return;

  running = true;
  paused = false;
  stopped = false;

  try {
    const total = data.scenes.length;

    for (let i = 0; i < total; i++) {
      if (stopped) break;

      while (paused && !stopped) {
        await sleep(500);
      }

      const scene = data.scenes[i];

      await notifyProgress(
        i + 1,
        total,
        `Preparando escena ${scene.number}`
      );

      // Adjuntar imagen de referencia
      await attachReference(data.referenceImage);

      if (stopped) break;

      // Localizar cuadro del prompt
      const promptBox = getPromptText();

      if (!promptBox) {
        throw new Error("No se encontró el cuadro del prompt.");
      }

      // Introducir prompt
      setPrompt(promptBox, scene.prompt);

      await sleep(1000);

      // Localizar botón de generación
      const generateButton = findGenerateButton(promptBox);

      if (!generateButton) {
        throw new Error("No se encontró el botón Generar.");
      }

      // Enviar escena
      generateButton.click();

      await notifyProgress(
        i + 1,
        total,
        `Generando escena ${scene.number}`
      );

      // Esperar resultado antes de continuar
      await waitUntilReady();

      await notifyProgress(
        i + 1,
        total,
        `Escena ${scene.number} procesada`
      );

      await sleep(3000);
    }

    await notifyProgress(
      total,
      total,
      stopped ? "Proceso detenido." : "Proceso terminado."
    );

  } catch (error) {
    console.error("FLOW AUTO STUDIO:", error);

    await notifyProgress(
      0,
      data.scenes.length,
      "Error: " + error.message
    );

  } finally {
    running = false;
    paused = false;
  }
}

// Recibir órdenes desde popup.js
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {

  if (message.action === "START_GENERATION") {
    generateScenes(message);

    sendResponse({ success: true });
  }

  if (message.action === "PAUSE_GENERATION") {
    paused = true;
    sendResponse({ success: true });
  }

  if (message.action === "STOP_GENERATION") {
    stopped = true;
    paused = false;
    sendResponse({ success: true });
  }

  return true;
});