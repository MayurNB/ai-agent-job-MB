function getFieldLabel(el) {
  if (el.id) {
    const label = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
    if (label && label.innerText.trim()) return label.innerText.trim();
  }
  const ariaLabel = el.getAttribute("aria-label") || el.getAttribute("aria-labelledby");
  if (ariaLabel) {
    const refEl = document.getElementById(ariaLabel);
    return refEl ? refEl.innerText.trim() : ariaLabel.trim();
  }
  if (el.placeholder) return el.placeholder.trim();
  const container = el.closest("div, td, li, label, fieldset");
  return container ? container.innerText.split("\n")[0].trim().slice(0, 120) : el.name || "Unknown Field";
}

function setNativeValue(el, value) {
  el.focus();
  const proto = Object.getPrototypeOf(el);
  const valueSetter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
  if (valueSetter) {
    valueSetter.call(el, value);
  } else {
    el.value = value;
  }
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
  el.dispatchEvent(new Event("blur", { bubbles: true }));
}

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === "GET_JD") {
    sendResponse({ jdText: (document.body.innerText || "").slice(0, 9000) });
  }

  if (request.action === "GET_FIELDS") {
    const elements = Array.from(document.querySelectorAll("input, textarea, select"))
      .filter(el => el.offsetParent !== null && !["hidden", "submit", "button", "file", "image", "reset"].includes(el.type));

    const fieldsData = elements.map((el, index) => {
      el.dataset.aiIndex = index;
      return {
        index,
        tag: el.tagName.toLowerCase(),
        type: el.type || "text",
        label: getFieldLabel(el),
        maxLength: el.maxLength > 0 ? el.maxLength : 500,
        options: el.tagName === "SELECT" ? Array.from(el.options).map(o => o.text.trim()) : []
      };
    });

    sendResponse({
      fields: fieldsData,
      jdSnippet: (document.body.innerText || "").slice(0, 2500)
    });
  }

  if (request.action === "FILL_FIELDS") {
    let filledCount = 0;
    const allTagged = document.querySelectorAll("[data-ai-index]");
    allTagged.forEach(el => { el.style.backgroundColor = "#fef7e0"; });

    request.answers.forEach(item => {
      const el = document.querySelector(`[data-ai-index="${item.index}"]`);
      if (!el || !item.value) return;

      if (el.tagName === "SELECT") {
        const match = Array.from(el.options).find(o => o.text.trim().toLowerCase() === String(item.value).toLowerCase());
        if (match) {
          el.value = match.value;
          el.dispatchEvent(new Event("change", { bubbles: true }));
          el.style.backgroundColor = "#e6f4ea";
          filledCount++;
        }
      } else {
        const limit = el.maxLength > 0 ? el.maxLength : 5000;
        setNativeValue(el, String(item.value).slice(0, limit));
        el.style.backgroundColor = "#e6f4ea";
        filledCount++;
      }
    });
    sendResponse({ filledCount });
  }
  return true;
});

document.addEventListener("change", (event) => {
  const el = event.target;
  if (!["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName)) return;
  if (["password", "file", "hidden", "submit", "button"].includes(el.type)) return;

  const question = getFieldLabel(el);
  const answer = el.tagName === "SELECT"
    ? el.options[el.selectedIndex]?.text.trim()
    : el.value.trim();

  if (question && answer && question !== "Unknown Field" && answer.length < 1000) {
    chrome.storage.local.get(["learnedAnswers"], (res) => {
      const memory = res.learnedAnswers || {};
      memory[question] = answer;
      chrome.storage.local.set({ learnedAnswers: memory });
    });
  }
}, true);
