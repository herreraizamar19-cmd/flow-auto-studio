
const imageInput = document.getElementById("referenceImage");
const imagePreview = document.getElementById("imagePreview");
const promptsInput = document.getElementById("prompts");
const sceneCount = document.getElementById("sceneCount");
const processBtn = document.getElementById("processBtn");
const startBtn = document.getElementById("startBtn");
const pauseBtn = document.getElementById("pauseBtn");
const stopBtn = document.getElementById("stopBtn");
const sceneList = document.getElementById("sceneList");
const statusText = document.getElementById("status");
const progressBar = document.getElementById("progressBar");

let scenes = [];
let referenceImage = null;

// Comprimir imagen de referencia
function compressImage(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = () => {
      const img = new Image();

      img.onload = () => {
        const canvas = document.createElement("canvas");
        const maxSize = 1200;

        let width = img.width;
        let height = img.height;

        if (Math.max(width, height) > maxSize) {
          const scale = maxSize / Math.max(width, height);
          width = Math.round(width * scale);
          height = Math.round(height * scale);
        }

        canvas.width = width;
        canvas.height = height;

        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, width, height);

        resolve(canvas.toDataURL("image/jpeg", 0.85));
      };

      img.onerror = reject;
      img.src = reader.result;
    };

    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

// Cargar imagen de referencia
imageInput.addEventListener("change", async () => {
  const file = imageInput.files[0];

  if (!file) return;

  if (!file.type.startsWith("image/")) {
    alert("Selecciona una imagen válida.");
    return;
  }

  try {
    statusText.textContent = "Procesando imagen...";

    referenceImage = await compressImage(file);

    imagePreview.innerHTML = "";

    const img = document.createElement("img");
    img.src = referenceImage;
    img.alt = "Imagen de referencia";

    imagePreview.appendChild(img);

    await chrome.storage.local.set({
      referenceImage
    });

    statusText.textContent = "Imagen de referencia guardada.";
  } catch (error) {
    console.error(error);
    statusText.textContent = "Error al cargar la imagen.";
  }
});

// Detectar y separar escenas
function extractScenes(text) {
  const regex = /^\s*ESCENA\s+(\d+)\s*$/gim;
  const matches = [...text.matchAll(regex)];
  const result = [];

  for (let i = 0; i < matches.length; i++) {
    const start = matches[i].index + matches[i][0].length;

    const end = i + 1 < matches.length
      ? matches[i + 1].index
      : text.length;

    const prompt = text.slice(start, end)
      .replace(/^\s*[-–—]*\s*/, "")
      .replace(/\s*-{5,}\s*/g, "\n")
      .trim();

    if (prompt) {
      result.push({
        number: Number(matches[i][1]),
        prompt
      });
    }
  }

  return result;
}

// Actualizar contador
promptsInput.addEventListener("input", () => {
  const detected = extractScenes(promptsInput.value);
  sceneCount.textContent = detected.length;
});

// Procesar escenas
processBtn.addEventListener("click", async () => {
  scenes = extractScenes(promptsInput.value);

  if (scenes.length === 0) {
    alert("No se encontraron escenas. Utiliza ESCENA 1, ESCENA 2, etc.");
    return;
  }

  if (scenes.length > 100) {
    alert("El máximo permitido es de 100 escenas.");
    return;
  }

  sceneList.innerHTML = "";

  scenes.forEach(scene => {
    const item = document.createElement("div");
    item.className = "scene-item";

    const title = document.createElement("strong");
    title.textContent = `ESCENA ${scene.number}`;

    const description = document.createElement("div");
    description.textContent =
      scene.prompt.substring(0, 110) +
      (scene.prompt.length > 110 ? "..." : "");

    item.append(title, description);
    sceneList.appendChild(item);
  });

  await chrome.storage.local.set({ scenes });

  statusText.textContent =
    `${scenes.length} escenas procesadas correctamente.`;

  progressBar.style.width = "0%";
});

// Buscar pestaña de Google Flow
async function getFlowTab() {
  const tabs = await chrome.tabs.query({
    active: true,
    currentWindow: true
  });

  const tab = tabs[0];

  if (
    !tab ||
    !tab.url ||
    !tab.url.startsWith("https://flow.google.com/")
  ) {
    alert("Abre Google Flow en Chrome antes de continuar.");
    return null;
  }

  return tab;
}

// Iniciar generación
startBtn.addEventListener("click", async () => {
  if (scenes.length === 0) {
    alert("Primero procesa tu lista de escenas.");
    return;
  }

  if (!referenceImage) {
    alert("Primero carga una imagen de referencia.");
    return;
  }

  const tab = await getFlowTab();

  if (!tab) return;

  try {
    await chrome.tabs.sendMessage(tab.id, {
      action: "START_GENERATION",
      scenes,
      referenceImage
    });

    statusText.textContent =
      "Instrucciones enviadas a Google Flow.";

  } catch (error) {
    console.error(error);

    statusText.textContent =
      "No se encontró el controlador. Revisa content.js.";
  }
});

// Pausar generación
pauseBtn.addEventListener("click", async () => {
  const tab = await getFlowTab();
  if (!tab) return;

  try {
    await chrome.tabs.sendMessage(tab.id, {
      action: "PAUSE_GENERATION"
    });

    statusText.textContent = "Solicitud de pausa enviada.";
  } catch (error) {
    statusText.textContent = "No se pudo pausar.";
  }
});

// Detener generación
stopBtn.addEventListener("click", async () => {
  const tab = await getFlowTab();
  if (!tab) return;

  try {
    await chrome.tabs.sendMessage(tab.id, {
      action: "STOP_GENERATION"
    });

    statusText.textContent = "Solicitud de detención enviada.";
  } catch (error) {
    statusText.textContent = "No se pudo detener.";
  }
});

// Recuperar imagen guardada
chrome.storage.local.get(["referenceImage"], data => {
  if (data.referenceImage) {
    referenceImage = data.referenceImage;

    const img = document.createElement("img");
    img.src = referenceImage;
    img.alt = "Imagen de referencia";

    imagePreview.appendChild(img);
  }
});