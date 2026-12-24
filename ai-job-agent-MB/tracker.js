function getTimestamp() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_${pad(now.getHours())}-${pad(now.getMinutes())}-${pad(now.getSeconds())}`;
}

document.addEventListener("DOMContentLoaded", () => {
  chrome.storage.local.get(["applications", "learnedAnswers"], (res) => {
    const apps = res.applications || [];
    const memory = res.learnedAnswers || {};

    document.getElementById("totalCount").innerText = apps.length;
    document.getElementById("interviewCount").innerText = apps.filter(a => a.status === "Interview").length;
    document.getElementById("memoryCount").innerText = Object.keys(memory).length;

    const tbody = document.getElementById("tableBody");
    apps.slice().reverse().forEach((app, revIndex) => {
      const realIndex = apps.length - 1 - revIndex;
      const row = document.createElement("tr");
      row.innerHTML = `
        <td>${app.date}</td>
        <td><strong>${app.company}</strong></td>
        <td>${app.url ? `<a href="${app.url}" target="_blank">${app.role}</a>` : app.role}</td>
        <td>${app.fileName}</td>
        <td>
          <select data-idx="${realIndex}">
            <option value="Applied" ${app.status === "Applied" ? "selected" : ""}>Applied</option>
            <option value="Interview" ${app.status === "Interview" ? "selected" : ""}>Interview</option>
            <option value="Offer" ${app.status === "Offer" ? "selected" : ""}>Offer</option>
            <option value="Rejected" ${app.status === "Rejected" ? "selected" : ""}>Rejected</option>
          </select>
        </td>
      `;
      tbody.appendChild(row);
    });

    tbody.addEventListener("change", (e) => {
      if (e.target.tagName === "SELECT") {
        apps[e.target.dataset.idx].status = e.target.value;
        chrome.storage.local.set({ applications: apps });
      }
    });
  });

  document.getElementById("exportJsonBtn").addEventListener("click", () => {
    chrome.storage.local.get(["userProfile", "rawResume", "applications", "learnedAnswers"], (res) => {
      const exportPayload = {
        exportedAt: new Date().toLocaleString(),
        storageType: "Local Browser Backup",
        candidateProfile: res.userProfile || {},
        rawResumeText: res.rawResume || "",
        learnedAIAnswers: res.learnedAnswers || {},
        applicationHistory: res.applications || []
      };
      const blob = new Blob([JSON.stringify(exportPayload, null, 2)], { type: "application/json" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `JobAgent_FullBackup_${getTimestamp()}.json`;
      a.click();
    });
  });

  document.getElementById("exportCsvBtn").addEventListener("click", () => {
    chrome.storage.local.get(["applications"], (res) => {
      const apps = res.applications || [];
      const rows = [["Applied Date & Time", "Company", "Role", "Resume File", "Status", "Job URL"]];
      apps.forEach(a => rows.push([a.date, a.company, a.role, a.fileName, a.status, a.url || ""]));
      const csv = rows.map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\n");
      const blob = new Blob([csv], { type: "text/csv" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `JobAgent_Applications_${getTimestamp()}.csv`;
      a.click();
    });
  });

  document.getElementById("importBtn").addEventListener("click", () => {
    document.getElementById("importFile").click();
  });

  document.getElementById("importFile").addEventListener("change", (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const parsed = JSON.parse(ev.target.result);
        const restoredData = {
          userProfile: parsed.candidateProfile || parsed.userProfile || {},
          rawResume: parsed.rawResumeText || parsed.rawResume || "",
          learnedAnswers: parsed.learnedAIAnswers || parsed.learnedAnswers || {},
          applications: parsed.applicationHistory || parsed.applications || []
        };
        chrome.storage.local.set(restoredData, () => {
          alert("Backup restored successfully!");
          location.reload();
        });
      } catch {
        alert("Invalid backup file.");
      }
    };
    reader.readAsText(file);
  });
});
