console.log("FLOW AUTO STUDIO: controlador iniciado");

let isRunning = false;
let isPaused = false;
let isStopped = false;

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function waitForElement(selector, timeout = 20000) {
  const start = Date.now();

  while (Date.now() - start < timeout) {
    const element = document.querySelector(selector);
    if (element) return element;
    await sleep(300);
  }

  throw new Error("No se encontró el elemento: " + selector);
}

function sendProgress(progress, message) {
  chrome.runtime.sendMessage({
    action: "GENERATION_PROGRESS",
    progress,
    message
  });
}

function base64ToFile(dataUrl, filename) {
  const parts = dataUrl.split(",");
  const mime = parts[0].match(/:(.*?);/)[1];
  const binary = atob(parts[1]);
  const bytes = new Uint8Array(binary.length);

  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }

  return new File([bytes], filename, { type: mime });
}

async function openIngredientsMenu() {
  const button = await waitForElement(
    'button[aria-label="Agregar ingredientes al cuadro de instrucción"]'
  );

  button.click();
  await sleep(800);
}

async function openUpload() {
  const uploadText = await waitForElement("span.upload-text");

  if (
    uploadText.textContent.trim() !==
    "Subir contenido multimedia"
  ) {
    throw new Error("No se encontró la opción de subir contenido.");
  }

  uploadText.click();
  await sleep(1000);
}

async function uploadReference(dataUrl) {
  if (!dataUrl) {
    throw new Error("No se recibió la imagen de referencia.");
  }

  const file = base64ToFile(
    dataUrl,
    "FLOW_AUTO_STUDIO_referencia.jpg"
  );

  await openIngredientsMenu();
  await openUpload();

  const input = await waitForElement('input[type="file"]');

  const transfer = new DataTransfer();
  transfer.items.add(file);
  input.files = transfer.files;

  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));

  return true;
}

async function waitForEnabledAddButton(timeout = 30000) {
  const start = Date.now();

  while (Date.now() - start < timeout) {
    const button = document.querySelector(
      "button.detail-add-to-prompt-btn"
    );

    if (
      button &&
      !button.disabled &&
      button.getAttribute("aria-disabled") !== "true" &&
      button.getBoundingClientRect().width > 0
    ) {
      const label = button.querySelector(".mdc-button__label");

      if (label?.textContent.trim() === "Agregar a la instrucción") {
        return button;
      }
    }

    await sleep(500);
  }

  throw new Error(
    "Google Flow no habilitó el botón para agregar la imagen."
  );
}

async function addImageToPrompt() {
  const button = await waitForEnabledAddButton();

  button.click();
  await sleep(2000);

  if (document.querySelector("button.detail-add-to-prompt-btn")) {
    throw new Error(
      "No se pudo confirmar que la imagen fue agregada."
    );
  }

  return true;
}

async function writePrompt(prompt) {
  if (!prompt || !prompt.trim()) {
    throw new Error("La escena no contiene instrucciones.");
  }

  const editor = await waitForElement(
    'div.ProseMirror[contenteditable="true"]'
  );

  editor.focus();

  document.execCommand("selectAll", false, null);
  document.execCommand("delete", false, null);

  const inserted = document.execCommand(
    "insertText",
    false,
    prompt.trim()
  );

  if (!inserted || !editor.innerText.trim()) {
    throw new Error(
      "No se pudo escribir la escena en Google Flow."
    );
  }

  await sleep(2000);

  if (!editor.innerText.trim()) {
    throw new Error(
      "El texto de la escena no quedó insertado."
    );
  }

  return true;
}

async function startFlowGeneration() {
  const button = await waitForElement(
    'button[aria-label="Iniciar generación"]'
  );

  if (
    button.disabled ||
    button.getAttribute("aria-disabled") === "true"
  ) {
    throw new Error(
      "El botón de generación sigue deshabilitado."
    );
  }

  const rect = button.getBoundingClientRect();

  if (rect.width === 0 || rect.height === 0) {
    throw new Error("El botón de generación no está visible.");
  }

  const x = Math.round(rect.left + rect.width / 2);
  const y = Math.round(rect.top + rect.height / 2);

  await new Promise((resolve, reject) => {
    chrome.runtime.sendMessage(
      {
        action: "FLOW_REAL_CLICK",
        x,
        y
      },
      response => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
          return;
        }

        if (!response?.success) {
          reject(new Error(
            response?.error || "Chrome no pudo realizar el clic."
          ));
          return;
        }

        resolve(response);
      }
    );
  });

  await sleep(1500);

  return true;
}

function getExistingImageIds() {
  return new Set(
    [...document.querySelectorAll("img.image[data-media-id]")]
      .map(img => img.dataset.mediaId)
  );
}

async function waitForNewImage(previousIds, timeout = 180000) {
  const start = Date.now();

  while (Date.now() - start < timeout) {
    if (isStopped) {
      throw new Error("Proceso detenido.");
    }

    await waitWhilePaused();

    const newImages = [
      ...document.querySelectorAll("img.image[data-media-id]")
    ].filter(img =>
      !previousIds.has(img.dataset.mediaId)
    );

    const loadedImage = newImages.find(img =>
      img.complete &&
      img.naturalWidth > 0 &&
      img.naturalHeight > 0
    );

    if (loadedImage) {
      return loadedImage.dataset.mediaId;
    }

    await sleep(1000);
  }

  throw new Error(
    "No apareció una imagen nueva dentro del tiempo de espera."
  );
}

function getScenePrompt(scene) {
  return typeof scene === "string"
    ? scene
    : scene?.prompt || scene?.text || "";
}

async function waitWhilePaused() {
  while (isPaused && !isStopped) {
    await sleep(300);
  }

  if (isStopped) {
    throw new Error("Proceso detenido.");
  }
}

async function generateScenes(scenes, referenceImage) {
  if (isRunning) {
    throw new Error("Ya existe un proceso en ejecución.");
  }

  if (!Array.isArray(scenes) || scenes.length === 0) {
    throw new Error("No se recibieron escenas.");
  }

  isRunning = true;
  isPaused = false;
  isStopped = false;

  try {
    const total = scenes.length;

    for (let i = 0; i < total; i++) {
      await waitWhilePaused();

      const prompt = getScenePrompt(scenes[i]);

      if (!prompt.trim()) {
        throw new Error(
          "La escena " + (i + 1) + " está vacía."
        );
      }

      const progress = Math.round((i / total) * 100);

      sendProgress(
        progress,
        "Preparando escena " + (i + 1) + " de " + total
      );

      const previousIds = getExistingImageIds();

      // Escribir la descripción de la escena.
      await writePrompt(prompt);

      await waitWhilePaused();

      // Volver a adjuntar la referencia en cada escena.
      if (referenceImage) {
        sendProgress(
          progress,
          "Adjuntando personaje de referencia a escena " +
          (i + 1) + " de " + total
        );

        await uploadReference(referenceImage);
        await addImageToPrompt();
      }

      await waitWhilePaused();

      sendProgress(
        progress,
        "Generando escena " + (i + 1) + " de " + total
      );

      await startFlowGeneration();

      // Esperar la nueva imagen antes de continuar.
      const newImageId = await waitForNewImage(previousIds);

      console.log(
        "FLOW AUTO STUDIO: imagen nueva detectada:",
        newImageId
      );

      sendProgress(
        Math.round(((i + 1) / total) * 100),
        "Escena " + (i + 1) + " de " + total + " completada."
      );

      await sleep(1500);
    }

    sendProgress(100, "Todas las escenas han terminado.");

    chrome.runtime.sendMessage({
      action: "GENERATION_COMPLETE",
      total
    });

    return {
      success: true,
      message: "Todas las escenas fueron procesadas.",
      total
    };

  } finally {
    isRunning = false;
  }
}

chrome.runtime.onMessage.addListener(
  (message, sender, sendResponse) => {

    if (message.action === "PING") {
      sendResponse({
        success: true,
        loaded: true,
        page: location.href
      });
      return true;
    }

    if (message.action === "START_GENERATION") {
      generateScenes(
        message.scenes,
        message.referenceImage
      )
        .then(result => sendResponse(result))
        .catch(error => {
          console.error("FLOW AUTO STUDIO:", error);

          sendProgress(0, "Error: " + error.message);

          sendResponse({
            success: false,
            error: error.message
          });
        });

      return true;
    }

    if (message.action === "PAUSE_GENERATION") {
      isPaused = true;

      sendResponse({
        success: true,
        message: "Proceso pausado."
      });

      return true;
    }

    if (message.action === "RESUME_GENERATION") {
      isPaused = false;

      sendResponse({
        success: true,
        message: "Proceso reanudado."
      });

      return true;
    }

    if (message.action === "STOP_GENERATION") {
      isStopped = true;
      isPaused = false;

      sendResponse({
        success: true,
        message: "Proceso detenido."
      });

      return true;
    }
  }
);