let uiTabId = null;
let over = false;

chrome.action.onClicked.addListener(() => {
  chrome.tabs.create({ url: chrome.runtime.getURL("popup.html") });
});

chrome.runtime.onInstalled.addListener(() => {
  console.log("🎯 Extension installed");
});

let registeredTabId = null;



function fetchWithTimeout(resource, options = {}, timeout = 12000) {
  return Promise.race([
    fetch(resource, options),
    new Promise((_, reject) =>
      setTimeout(() => reject(new Error("Fetch timed out")), timeout)
    )
  ]);
}



async function scrapeEmailFromWebsite(url) {
  try {


    let text = "";
    try {
      const response = await fetchWithTimeout(url);
      text = await response.text();
    } catch (err) {
      console.warn(`Skipping fetch for ${url}: ${err.message}`);
      return ""; // or handle however you prefer
    }

    const emailRegex = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.(?!jpg|jpeg|png|webp|gif|svg|pdf)([a-zA-Z]{2,})/g;
    const matches = text.match(emailRegex);

    console.log(matches);
    return matches ? matches[0] : "";
  } catch (error) {
    console.error("Failed to fetch from", url, error);
    return "";
  }
}










chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === "fetchHTML") {
    fetch(msg.url)
      .then(res => res.text())
      .then(html => sendResponse({ html }))
      .catch(err => sendResponse({ error: err.toString() }));
    return true; // keep channel open for async
  }
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {


  if (message.action === "resetAndReturn") {

    console.log("START OVER MESSAGE RECIEVED");
    // Clear saved leads
    chrome.storage.local.clear(() => {
      console.log("🧹 Leads reset from storage");
    });

    // Close the Google Maps tab
    if (sender.tab?.id) {
      chrome.tabs.remove(sender.tab.id);
    }

    // Return to popup.html tab (UI tab)
    if (uiTabId !== null) {
      chrome.tabs.update(uiTabId, {
        active: true,
        url: chrome.runtime.getURL("popup.html")
      });
    } else {
      // Fallback: open new UI tab
      chrome.tabs.create({ url: chrome.runtime.getURL("popup.html") });
    }
  }


  if (message.action === "registerTab") {
    registeredTabId = sender.tab?.id;
  }

  if (message.action === "registerUITab") {
    if (sender.tab?.id) {
      uiTabId = sender.tab.id;
      console.log("✅ UI tab registered:", uiTabId);
    }
  }

  if (message.action === "openMaps") {
    chrome.tabs.create({ url: message.url }, (tab) => {
      chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: ["maps.js"]
      });
    });
  }

  if (message.action === "doneCollecting") {
    console.log("✅ Received 'doneCollecting'");
    if (uiTabId !== null) {
      chrome.tabs.update(uiTabId, { active: true }, () => {
        chrome.tabs.sendMessage(uiTabId, { action: "showSpreadsheet" });
      });
    } else {
      // Fallback: open new UI tab and register it once it's ready
      chrome.tabs.create({ url: chrome.runtime.getURL("popup.html") }, (tab) => {
        uiTabId = tab.id; // ✅ Set uiTabId so we don’t open more than one
        // Delay sending message until content script loads
        setTimeout(() => {
          chrome.tabs.sendMessage(uiTabId, { action: "showSpreadsheet" });
        }, 1500);
      });
    }
  }

  if (message.action === "reset") {
    over = true;
    console.log("setting it to true");
    chrome.storage.local.clear(() => {
      console.log("🧹 Storage cleared");
    });

    chrome.tabs.query({}, (tabs) => {
      tabs.forEach((tab) => {
        if (tab.url?.includes("google.com/maps")) {
          chrome.tabs.remove(tab.id);
        }
      });
    });

    if (uiTabId !== null) {
      chrome.tabs.update(uiTabId, { url: chrome.runtime.getURL("popup.html") });
    }
  }

  if (message.action === "addEmails") {
    console.log("🔍 Starting email scraping...");
    over=false;
    chrome.storage.local.get("leads", async ({ leads }) => {
      const updatedLeads = [];



      for (const [index, lead] of leads.entries()) {
        console.log(over)



        let email = "";

        if (!lead.website) {
          email = "";
        } else {
          email = await scrapeEmailFromWebsite(lead.website);
          lead.email = email;
          updatedLeads.push(lead); // ✅ Fix: Actually add to updated list
        }
        if(over){
          console.warn("❌ Process cancelled");
          return;
        }
        // ✅ Always update progress — even on timeout or skip
        chrome.runtime.sendMessage({
          action: "updateProgress",
          current: index + 1,
          total: leads.length
        });
      }

      console.log("checked all leads");
      console.log(leads);


      chrome.storage.local.set({ leads: updatedLeads }, () => {
        if (uiTabId !== null) {
          chrome.tabs.sendMessage(uiTabId, { action: "showSpreadsheet", leads: leads});
        }
      });
      //chrome.tabs.sendMessage(uiTabId, { action: "showSpreadsheet", leads: leads });
      console.log("✅ All emails checked and saved");
    });
  }
});
