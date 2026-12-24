function showStatus(msg, isError) {
  var el = document.getElementById("status");
  el.style.display = "block";
  el.style.background = isError ? "#fce8e6" : "#e6f4ea";
  el.style.color = isError ? "#c5221f" : "#137333";
  el.innerText = msg;
}

function getTimestamp() {
  var now = new Date();
  function pad(n) { return String(n).padStart(2, "0"); }
  return now.getFullYear() + "-" + pad(now.getMonth() + 1) + "-" + pad(now.getDate()) + "_" + pad(now.getHours()) + "-" + pad(now.getMinutes()) + "-" + pad(now.getSeconds());
}

function downloadFullDataBackup() {
  chrome.storage.local.get(["userProfile", "rawResume", "applications", "learnedAnswers"], function(res) {
    var timestamp = getTimestamp();
    var exportPayload = {
      exportedAt: new Date().toLocaleString(),
      storageType: "Local Browser Backup",
      candidateProfile: res.userProfile || {},
      rawResumeText: res.rawResume || "",
      learnedAIAnswers: res.learnedAnswers || {},
      applicationHistory: res.applications || []
    };

    var blob = new Blob([JSON.stringify(exportPayload, null, 2)], { type: "application/json" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "JobAgent_Backup_" + timestamp + ".json";
    a.click();
    showStatus("Backup downloaded: JobAgent_Backup_" + timestamp + ".json", false);
  });
}

document.addEventListener("DOMContentLoaded", function() {
  var apiKeyInput = document.getElementById("apiKey");
  var rawResumeInput = document.getElementById("rawResume");

  chrome.storage.local.get(["apiKey", "rawResume"], function(res) {
    if (res.apiKey) apiKeyInput.value = res.apiKey;
    if (res.rawResume) rawResumeInput.value = res.rawResume;
  });

  apiKeyInput.addEventListener("input", function() {
    chrome.storage.local.set({ apiKey: apiKeyInput.value.trim() });
  });

  rawResumeInput.addEventListener("input", function() {
    chrome.storage.local.set({ rawResume: rawResumeInput.value });
  });
});

async function askGemini(apiKey, prompt) {
  var models = ["gemini-3.5-flash-lite", "gemini-helium", "gemini-3.5-flash-lite"];

  var lastError = "All AI models are temporarily busy. Please try again in a few seconds.";

  for (var i = 0; i < models.length; i++) {
    var model = models[i];
    var sub = "generativelanguage";
    var dom = "googleapis.com";
    var endpoint = "https://" + sub + "." + dom + "/v1beta/models/" + model + ":generateContent?key=" + encodeURIComponent(apiKey);

    try {
      var response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { responseMimeType: "application/json" }
        })
      });

      var rawText = await response.text();
      var data;
      try {
        data = JSON.parse(rawText);
      } catch (e) {
        throw new Error("Invalid API response. Please check your Gemini API key.");
      }

      if (data.error) {
        lastError = data.error.message;
        if (lastError.indexOf("high demand") !== -1 || lastError.indexOf("overloaded") !== -1 || lastError.indexOf("no longer available") !== -1 || data.error.code === 503 || data.error.code === 429 || data.error.code === 404) {
          continue;
        }
        throw new Error(lastError);
      }

      return JSON.parse(data.candidates[0].content.parts[0].text);
    } catch (err) {
      lastError = err.message;
    }
  }

  throw new Error(lastError);
}

// BUTTON 1: Parse Raw Resume
document.getElementById("saveBtn").addEventListener("click", async function() {
  var apiKey = document.getElementById("apiKey").value.trim();
  var rawResume = document.getElementById("rawResume").value.trim();
  if (!apiKey || !rawResume) return showStatus("Please enter both your API key and resume text.", true);

  showStatus("AI is structuring your profile...", false);
  try {
    var prompt = "Extract structured candidate details from this resume text into JSON. Resume Text: " + rawResume + " Return ONLY valid JSON with keys: fullName, firstName, lastName, email, phone, city, linkedin, github, portfolio, education, experienceSummary, projectsSummary, skills.";
    var structuredProfile = await askGemini(apiKey, prompt);
    chrome.storage.local.set({ apiKey: apiKey, rawResume: rawResume, userProfile: structuredProfile }, function() {
      showStatus("Profile saved locally for " + (structuredProfile.fullName || "Candidate") + "!", false);
    });
  } catch (err) {
    showStatus("Error: " + err.message, true);
  }
});

// BUTTON 2: Tailor Resume + Auto-Name PDF + Log Application
document.getElementById("resumeBtn").addEventListener("click", async function() {
  chrome.storage.local.get(["apiKey", "userProfile", "rawResume", "applications"], async function(res) {
    if (!res.apiKey || !res.userProfile) return showStatus("Save your profile first!", true);

    showStatus("Reading Job Description & tailoring resume...", false);
    var tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    var tab = tabs[0];

    chrome.tabs.sendMessage(tab.id, { action: "GET_JD" }, async function(pageData) {
      if (chrome.runtime.lastError || !pageData) {
        return showStatus("Refresh the job webpage and try again.", true);
      }
      try {
        var prompt = "You are an expert ATS resume writer. Tailor the candidate resume to match the Job Description below. Never invent fake experience or skills. Candidate Data: " + res.rawResume + " Job Description: " + pageData.jdText + " Return ONLY valid JSON with keys: company, role, summary, skills, experienceHtml (HTML ul/li list), projectsHtml (HTML ul/li list), education.";
        var aiResume = await askGemini(res.apiKey, prompt);
        var safeName = (res.userProfile.fullName || "Candidate").replace(/[^a-zA-Z0-9]/g, "_");
        var safeComp = (aiResume.company || "Company").replace(/[^a-zA-Z0-9]/g, "_");
        var safeRole = (aiResume.role || "Role").replace(/[^a-zA-Z0-9]/g, "_");
        var fileName = safeName + "_" + safeComp + "_" + safeRole;

        var apps = res.applications || [];
        apps.push({
          company: aiResume.company || "Unknown",
          role: aiResume.role || "Unknown",
          date: new Date().toLocaleString(),
          fileName: fileName + ".pdf",
          url: tab.url,
          status: "Applied"
        });
        chrome.storage.local.set({ applications: apps });

        var p = res.userProfile;
        var contactLine = [p.email, p.phone, p.city, p.linkedin, p.github].filter(Boolean).join(" | ");
        var resumeHtml = "<!DOCTYPE html><html><head><meta charset='UTF-8'><title>" + fileName + "</title>" +
          "<style>body{font-family:Arial,sans-serif;color:#222;max-width:780px;margin:30px auto;padding:20px;line-height:1.45;font-size:13px;}h1{margin:0;font-size:22px;text-transform:uppercase;}.contact{color:#555;margin-bottom:12px;font-size:12px;}h2{font-size:14px;border-bottom:1.5px solid #222;padding-bottom:3px;margin-top:16px;text-transform:uppercase;}ul{margin:6px 0;padding-left:18px;}li{margin-bottom:4px;}</style></head><body>" +
          "<h1>" + (p.fullName || "") + "</h1>" +
          "<div class='contact'>" + contactLine + "</div>" +
          "<h2>Professional Summary</h2><p>" + aiResume.summary + "</p>" +
          "<h2>Technical Skills</h2><p>" + aiResume.skills + "</p>" +
          "<h2>Experience</h2>" + aiResume.experienceHtml +
          "<h2>Key Projects</h2>" + aiResume.projectsHtml +
          "<h2>Education</h2><p>" + aiResume.education + "</p>" +
          "<script>window.onload = function() { setTimeout(function() { window.print(); }, 300); };</script>" +
          "</body></html>";

        var blob = new Blob([resumeHtml], { type: "text/html" });
        chrome.tabs.create({ url: URL.createObjectURL(blob) });
        showStatus("PDF ready (" + fileName + ".pdf) & logged!", false);
      } catch (err) {
        showStatus("Error: " + err.message, true);
      }
    });
  });
});

// BUTTON 3: Autofill Portal Form
document.getElementById("fillBtn").addEventListener("click", async function() {
  chrome.storage.local.get(["apiKey", "userProfile", "rawResume", "learnedAnswers"], async function(res) {
    if (!res.apiKey || !res.userProfile) return showStatus("Save your profile first!", true);

    showStatus("Scanning portal fields & generating answers...", false);
    var tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    var tab = tabs[0];

    chrome.tabs.sendMessage(tab.id, { action: "GET_FIELDS" }, async function(formData) {
      if (chrome.runtime.lastError || !formData) {
        return showStatus("Refresh the job page and try again.", true);
      }
      if (!formData.fields.length) return showStatus("No visible form fields found on this screen.", true);

      try {
        var prompt = "Fill out these job portal fields accurately using Candidate Profile, Resume, and Learned Answers. Rules: 1. Strictly obey maxLength (stay 10 chars below). 2. If options list is provided, return exact matching string. 3. If unknown, return empty string. Candidate Profile: " + JSON.stringify(res.userProfile) + " Full Background: " + res.rawResume + " Learned Answers: " + JSON.stringify(res.learnedAnswers || {}) + " Job Context: " + formData.jdSnippet + " Form Fields: " + JSON.stringify(formData.fields) + " Return ONLY a JSON array: [{\"index\": 0, \"value\": \"answer\"}]";
        var answers = await askGemini(res.apiKey, prompt);
        chrome.tabs.sendMessage(tab.id, { action: "FILL_FIELDS", answers: answers }, function(fillRes) {
          showStatus("Filled " + fillRes.filledCount + " fields (Green = Filled, Yellow = Check manually).", false);
        });
      } catch (err) {
        showStatus("Error: " + err.message, true);
      }
    });
  });
});

// BUTTON 4: Open Tracker Dashboard
document.getElementById("trackerBtn").addEventListener("click", function() {
chrome.tabs.create({ url: chrome.runtime.getURL("tracker.html") });
});
// BUTTON 5: Instant Timestamped Backup Download
document.getElementById("quickDownloadBtn").addEventListener("click", downloadFullDataBackup);
// V2 Cloud Upgrade Interest Link
document.getElementById("v2VoteLink").addEventListener("click", function(e) {
e.preventDefault();
  chrome.tabs.create({ url: "https://google.com" });

});