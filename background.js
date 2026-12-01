
chrome.runtime.onInstalled.addListener(() => {
  console.log("FLOW AUTO STUDIO instalado correctamente.");
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {

  if (message.action === "GENERATION_PROGRESS") {
    chrome.runtime.sendMessage({
      action: "UPDATE_PROGRESS",
      current: message.current,
      total: message.total,
      status: message.status
    }).catch(() => {});
  }

  if (message.action === "GENERATION_COMPLETE") {
    chrome.runtime.sendMessage({
      action: "UPDATE_PROGRESS",
      current: message.total,
      total: message.total,
      status: "Generación terminada."
    }).catch(() => {});
  }

  return true;
});