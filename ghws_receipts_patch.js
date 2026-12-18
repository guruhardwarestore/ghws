/* GHWS Live Receipts & Zero-Refresh Patch (Sent -> Delivered -> Read) */
(function () {
  const deliveredWriteGuard = new Set();
  const readWriteGuard = new Set();
  const toastOnceGuard = new Set();

  function nowStamp() {
    if (typeof formatEstimateDateTime === "function") return formatEstimateDateTime(new Date());
    return new Date().toLocaleString("en-IN");
  }

  function writeReceiptField(enqId, fieldName, value) {
    if (!enqId || !fieldName || typeof getEnquiriesList !== "function" || typeof saveEnquiriesList !== "function") return;
    const list = getEnquiriesList();
    const idx = list.findIndex(e => e && e.id === enqId);
    if (idx < 0) return;
    if (list[idx][fieldName]) return; // write once
    list[idx][fieldName] = value;
    list[idx]._updatedTs = Date.now();
    saveEnquiriesList(list, enqId);
  }

  // 1. Auto-mark Delivered when Firestore snapshot delivers to Owner or Customer
  window.ghwsApplyAutoDeliveryReceipts = function (mergedList) {
    if (!Array.isArray(mergedList) || typeof currentSession === "undefined" || !currentSession) return;
    const ts = nowStamp();

    if (currentSession.role === "owner") {
      mergedList.forEach(enq => {
        if (!enq || !enq.id) return;
        if (enq.stage === "PENDING" && !enq.quotationDeliveredAt) {
          const key = `q_del_${enq.id}`;
          if (!deliveredWriteGuard.has(key)) {
            deliveredWriteGuard.add(key);
            writeReceiptField(enq.id, "quotationDeliveredAt", ts);
          }
        }
      });
    } else if (currentSession.role === "customer") {
      const myPhone = currentSession.phone;
      mergedList.forEach(enq => {
        if (!enq || !enq.id || enq.customerPhone !== myPhone) return;
        if (enq.stage === "ESTIMATE_SEND" && !enq.estimateDeliveredAt) {
          const key = `e_del_${enq.id}`;
          if (!deliveredWriteGuard.has(key)) {
            deliveredWriteGuard.add(key);
            writeReceiptField(enq.id, "estimateDeliveredAt", ts);
          }
        }
        const toastKey = `toast_${enq.id}_${enq.stage}_${enq.deliveryDone ? "done" : ""}`;
        if (!toastOnceGuard.has(toastKey) && (enq.stage === "ESTIMATE_SEND" || enq.deliveryDone)) {
          toastOnceGuard.add(toastKey);
          if (typeof activeBottomNav !== "undefined" && activeBottomNav !== "estimates" && typeof showToast === "function") {
            showToast(enq.deliveryDone ? `Delivery done for ${enq.id}!` : `New estimate ${enq.id} arrived!`, "🔔");
          }
        }
      });
    }
  };

  // 2. Zero-refresh UI refresh hook after snapshot merge
  window.ghwsRefreshActiveUi = function () {
    if (typeof updateEnquiryBadges === "function") updateEnquiryBadges();
    if (typeof updateCustomerEstimateBadges === "function") updateCustomerEstimateBadges();
    if (typeof activeBottomNav !== "undefined") {
      if (activeBottomNav === "enquiries" && typeof renderEnquiriesPage === "function") renderEnquiriesPage();
      if (activeBottomNav === "estimates" && typeof renderCustomerEstimatesPage === "function") renderCustomerEstimatesPage();
    }
  };

  // 3. Wrap toggleOrderCardExpand to record Read once when card is expanded
  const origToggle = window.toggleOrderCardExpand;
  if (typeof origToggle === "function") {
    window.toggleOrderCardExpand = function (cardKey) {
      origToggle(cardKey);
      if (!cardKey || typeof currentSession === "undefined" || !currentSession) return;
      const ts = nowStamp();

      if (cardKey.startsWith("owner_") && currentSession.role === "owner") {
        const enqId = cardKey.slice("owner_".length);
        const rKey = `q_read_${enqId}`;
        if (!readWriteGuard.has(rKey)) {
          readWriteGuard.add(rKey);
          writeReceiptField(enqId, "quotationReadAt", ts);
        }
      } else if (cardKey.startsWith("cust_") && currentSession.role === "customer") {
        const enqId = cardKey.slice("cust_".length);
        const rKey = `e_read_${enqId}`;
        if (!readWriteGuard.has(rKey)) {
          readWriteGuard.add(rKey);
          writeReceiptField(enqId, "estimateReadAt", ts);
        }
      }
    };
  }

  // 4. Helper for rendering Sent -> Delivered -> Read line on cards
  window.ghwsReceiptLineHtml = function (enq, mode) {
    if (!enq) return "";
    if (mode === "quotation") {
      const sent = enq.createdAt || "Sent";
      const del = enq.quotationDeliveredAt ? `✓✓ Delivered (${enq.quotationDeliveredAt})` : "✓ Sent";
      const read = enq.quotationReadAt ? `• 👁 Read (${enq.quotationReadAt})` : "";
      return `<span class="text-[10px] font-bold text-stone-600">Quote: ${del} ${read}</span>`;
    }
    if (!enq.estimateSentAt && enq.stage === "PENDING") return "";
    const del = enq.estimateDeliveredAt ? `✓✓ Delivered (${enq.estimateDeliveredAt})` : "✓ Sent";
    const read = enq.estimateReadAt ? `• 👁 Read (${enq.estimateReadAt})` : "";
    return `<span class="text-[10px] font-bold text-emerald-800">Estimate: ${del} ${read}</span>`;
  };
})();
