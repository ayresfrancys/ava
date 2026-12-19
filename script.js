"use strict";
let cardCounter = 0;
const $ = (selector, root = document) => root.querySelector(selector);
const cardsContainer = $("#cardsContainer");
const SCALE = 100000;
// MISSING is an editable display suffix, not part of the material identifier.
function partNumber(value) {
  return String(value ?? "").trim().replace(/\s+MISSING$/i, "").trim();
}
function partNumberKey(value) {
  return partNumber(value).toUpperCase();
} 

function lerQuantidade(input) {
  const raw = input.value.trim();
  if (!raw) return { ok: false, error: "Required field" };
  const number = Number(raw);
  if (
    !Number.isFinite(number) ||
    number <= 0 ||
    !/^\d+(?:\.\d{1,5})?$/.test(raw)
  ) {
    return {
      ok: false,
      error: "Enter a positive number with up to 5 decimal places",
    };
  }
  const units = Math.round(number * SCALE);
  if (!Number.isSafeInteger(units) || units <= 0)
    return { ok: false, error: "Value exceeds the supported range" };
  return { ok: true, units };
}

function mixCount() {
  const n = Number($("#totalMixes").value);
  return Number.isSafeInteger(n) && n > 0 ? n : 1;
}
function setBaseQuantity(card, raw) {
  card.dataset.baseQty = String(raw ?? "");
  const input = $(".qty-input", card);
  const q = Number(card.dataset.baseQty);
  const baseUnits = Math.round(q * mixCount() * SCALE);
  const units = baseUnits;
  input.value =
    q > 0 && Number.isSafeInteger(units) && units > 0
      ? String(units / SCALE)
      : "";
  input.title =
    "Quantity per mix: " + card.dataset.baseQty + " × " + mixCount();
}
function recalculateMixes() {
  const rows = [...cardsContainer.children];
  bulkImport = true;
  try {
    for (const card of rows) {
      const input = $(".qty-input", card);
      const old = input.value;
      setBaseQuantity(card, card.dataset.baseQty ?? old);
      if (old !== input.value && $(".pick-checkbox", card).checked) {
        $(".pick-checkbox", card).checked = false;
      }
      updateLots(card);
      updateCheckEligibility(card);
      calcularCard(card);
    }
  } finally {
    bulkImport = false;
  }
  ordenarCardsPorQuantidade();
  atualizarResumo();
  refreshPickState();
}

function criarNovoCard() {
  const id = `card-${++cardCounter}`;
  const card = document.createElement("tr");
  card.className = "item-card";
  card.dataset.id = id;
 
  card.innerHTML = `
        <td><label for="${id}-part">PART NUMBER</label>
                <div class="part-check-row"><label class="pick-check-label" for="${id}-picked"><input id="${id}-picked" class="pick-checkbox" type="checkbox" disabled aria-label="Item checked" title="Complete LOT / BATCH and PACK SIZE"></label><input id="${id}-part" type="text" class="part-input" list="catalogParts" autocomplete="off" placeholder="E.g. A123"></div></td>
        <td><label for="${id}-desc">DESCRIPTION</label>
                <input id="${id}-desc" type="text" class="desc-input" list="catalogDescriptions" autocomplete="off" placeholder="Description"></td>
        <td><label for="${id}-qty">QTY</label>
                <input id="${id}-qty" type="number" class="qty-input" inputmode="decimal" placeholder="0" min="0.00001" step="0.00001"></td>
        <td><label for="${id}-bags">BAGS</label>
                <input id="${id}-bags" type="number" class="total-bags-input" readonly placeholder="0"></td>
        <td><label for="${id}-rest">REMAINDER</label>
                <input id="${id}-rest" type="text" class="resto-input" readonly placeholder="0.00"></td>
        <td data-mobile-label="ON HAND"><div class="catalog-stock" hidden></div></td>
        <td><label for="${id}-lot">LOT / BATCH</label>
                <div class="lot-inline"><div class="lot-rows"></div><datalist id="${id}-lots"></datalist><button type="button" class="lot-add">+ LOT</button><div class="lot-status" role="status"></div></div></td>
        <td data-mobile-label="COMMENTS"><input class="comments-input" type="text" aria-label="Comments" placeholder="Comments"></td>
        <td><label for="${id}-pack">BAG SIZE <span class="pack-size-badge">REQUIRED</span></label>
                <input id="${id}-pack" type="number" class="pack-size-input required-field" inputmode="decimal" placeholder="E.g. 25" min="0.00001" step="0.00001"><p class="card-error" role="status" aria-live="polite"></p></td>
        <td><label for="${id}-rack">RACK LOCATION</label>
            <input id="${id}-rack" type="text" class="rack-location-input" placeholder="E.g. A-2-3" maxlength="12" autocomplete="off"></td>
        
`;
  addLot(card);
  updateLots(card);
  return card;
}

function addLot(card) {
  const row = document.createElement("div");
  row.className = "lot-row";
  row.innerHTML = `<input type="text" class="lot-input" autocomplete="off" placeholder="Lot number" aria-label="Lot number"><input type="number" class="lot-qty" min="0.00001" step="0.00001" placeholder="KG/L" aria-label="Lot quantity"><button type="button" class="lot-remove" aria-label="Remove lot">×</button>`;
  $(".lot-input", row).setAttribute("list", card.dataset.id + "-lots");
  if (!$(".lot-row", card)) $(".lot-input", row).id = card.dataset.id + "-lot";
  $(".lot-rows", card).append(row);
  return row;
}
function lotData(card) {
  const qty = lerQuantidade($(".qty-input", card));
  let total = 0;
  const entries = [];
  let valid = true;
  for (const row of card.querySelectorAll(".lot-row")) {
    const lot = $(".lot-input", row).value.trim(),
      input = $(".lot-qty", row);
    if (!lot && !input.value.trim()) continue;
    const q = lerQuantidade(input);
    if (!lot || !q.ok) {
      valid = false;
      continue;
    }
    total += q.units;
    entries.push({ lot, units: q.units });
  }
  return {
    entries,
    total,
    qty,
    valid,
    matched:
      valid &&
      qty.ok &&
      entries.length > 0 &&
      Number.isSafeInteger(total) &&
      total === qty.units,
  };
}
function updateLots(card) {
  const d = lotData(card),
    el = $(".lot-status", card);
  const fmt = (n) => String(n / SCALE);
  let msg = "Enter lot quantities",
    state = "pending";
  if (!d.valid) {
    msg = "Complete lot and quantity";
    state = "error";
  } else if (d.qty.ok) {
    const diff = d.qty.units - d.total;
    state = d.matched ? "matched" : diff < 0 ? "error" : "pending";
    msg =
      fmt(d.total) +
      " / " +
      fmt(d.qty.units) +
      " KG/L · " +
      (d.matched
        ? "MATCHED"
        : diff < 0
          ? "EXCEEDED " + fmt(-diff)
          : "MISSING " + fmt(diff));
  }
  el.textContent = msg;
  el.dataset.state = state;
  return d.matched;
}

function updateCheckEligibility(card) {
  const checkbox = $(".pick-checkbox", card);
  const eligible = Boolean(
    partNumber($(".part-input", card).value) &&
    lotData(card).matched &&
    card.dataset.manualPack === "true" &&
    lerQuantidade($(".pack-size-input", card)).ok,
  );
  if (!eligible && checkbox.checked) {
    checkbox.checked = false;
    processPickCheck(card, false);
  }
  checkbox.disabled = !eligible;
  checkbox.title = eligible
    ? "Item checked"
    : "Complete LOT / BATCH and PACK SIZE";
  return eligible;
}

function dadosCard(card) {
  const qty = lerQuantidade($(".qty-input", card));
  const pack = lerQuantidade($(".pack-size-input", card));
  const hasQuantity = $(".qty-input", card).value.trim() !== "";
  const hasPack = $(".pack-size-input", card).value.trim() !== "";
  const hasAny = [...card.querySelectorAll("input:not([readonly])")].some(
    (el) => (el.type === "checkbox" ? el.checked : el.value.trim()),
  );
  if (!hasQuantity && !hasPack) return { valid: false, hasAny, message: "" };
  if (!qty.ok) return { valid: false, hasAny, message: `QTY: ${qty.error}` };
  if (!pack.ok)
    return { valid: false, hasAny, message: `Bag size: ${pack.error}` };
  const bags = Math.floor(qty.units / pack.units);
  const restUnits = qty.units % pack.units;
  return { valid: true, hasAny, bags, restUnits };
}

let bulkImport = false;
function calcularCard(card) {
  const data = dadosCard(card);
  $(".total-bags-input", card).value = data.valid ? String(data.bags) : "";
  $(".resto-input", card).value = data.valid
    ? (data.restUnits / SCALE).toFixed(5)
    : "";
  $(".card-error", card).textContent = data.message || "";
  if (!bulkImport) atualizarResumo();
}

function atualizarResumo() {
  let bags = 0;
  let restos = 0;
  for (const card of cardsContainer.children) {
    const data = dadosCard(card);
    if (!data.valid) continue;
    bags += data.bags;
    restos += data.restUnits;
  }
  $("#totalSacos").textContent = String(bags);
  $("#totalResto").textContent = (restos / SCALE).toFixed(5);
}


function ordenarCardsPorQuantidade() {
  const cards = [...cardsContainer.children];
  const quantidade = (card) => {
    const result = lerQuantidade($(".qty-input", card));
    return result.ok ? result.units : -1;
  };
  cards.sort((a, b) => {
    const aDone = $(".pick-checkbox", a).checked;
    const bDone = $(".pick-checkbox", b).checked;
    return (
      Number(aDone) - Number(bDone) ||
      (aDone ? 0 : quantidade(b) - quantidade(a))
    );
  });
  for (const card of cards) cardsContainer.appendChild(card);
}

function adicionarNovoCard({ scroll = true } = {}) {
  const card = criarNovoCard();
  const firstChecked = cardsContainer
    .querySelector(".pick-checkbox:checked")
    ?.closest(".item-card");
  cardsContainer.insertBefore(card, firstChecked || null);
  if (scroll) card.scrollIntoView({ behavior: "smooth", block: "nearest" });
  return card;
}

function assegurarCardVazio() {
  const cards = [...cardsContainer.children];
  if (!cards.length || cards.every((card) => dadosCard(card).hasAny)) {
    adicionarNovoCard({ scroll: false });
  }
}

cardsContainer.addEventListener("input", (event) => {
  const card = event.target.closest(".item-card");
  if (!card) return;
  if (event.target.matches(".part-input")) handlePartMissingEdit(card);
  if (event.target.matches(".lot-input, .lot-qty")) {
    // Editing a previously verified batch requires confirming the item again.
    const check = $(".pick-checkbox", card);
    if (check.checked) {
      check.checked = false;
      processPickCheck(card, false);
    }
    const row = event.target.closest(".lot-row");
    if (event.target.matches(".lot-input")) {
      card.dataset.manualLot = "true";
      autoFillBatchQuantity(card, row, false);
    } else {
      delete row.dataset.autoQty;
      event.target.removeAttribute("title");
    }
  }
  if (event.isTrusted && event.target.matches(".pack-size-input"))
    card.dataset.manualPack = "true";
  if (
    event.target.matches(
      ".part-input, .lot-input, .lot-qty, .qty-input, .pack-size-input",
    )
  ) {
    updateLots(card);
    updateCheckEligibility(card);
  }
  if (event.target.matches(".qty-input")) {
    const q = lerQuantidade(event.target);
    card.dataset.baseQty = q.ok
      ? String(q.units / SCALE / mixCount())
      : event.target.value;
  }
  if (event.target.matches(".qty-input, .pack-size-input")) calcularCard(card);
  assegurarCardVazio();
});
cardsContainer.addEventListener("change", (event) => {
  const card = event.target.closest(".item-card");
  if (!card) return;
  if (event.target.matches(".pick-checkbox")) {
    if (event.target.checked && !canCheckSharedStock(card)) {
      event.target.checked = false;
      refreshStock();
      showAutoNextStatus("Insufficient batch stock across jobs. Review the lot quantities.");
      return;
    }
    processPickCheck(card, event.target.checked);
    if (event.isTrusted && event.target.checked) {
      // Print while the original Job is still active, so its label is correct.
      imprimirRemainderBatch(card);
      if ($("#autoNextJob").checked) advanceToNextJob(card);
    }
    return;
  }
  if (event.target.matches(".lot-input")) {
    // A manually typed, unlisted batch can receive a suggested demand quantity
    // only after the operator has finished typing; stock remains UNKNOWN.
    autoFillBatchQuantity(card, event.target.closest(".lot-row"), true);
    updateLots(card);
    updateCheckEligibility(card);
    refreshStock();
  }
  if (event.target.matches(".qty-input")) ordenarCardsPorQuantidade();
  assegurarCardVazio();
});
cardsContainer.addEventListener("focusout", (event) => {
  if (event.target.matches(".qty-input")) ordenarCardsPorQuantidade();
  if (event.target.matches(".part-input")) queueMaterialRequirements();
});
cardsContainer.addEventListener("click", (event) => {
  const card = event.target.closest(".item-card");
  if (card && event.target.matches(".lot-add, .lot-remove")) {
    if (event.target.matches(".lot-add")) {
      $(".lot-input", addLot(card)).focus();
    } else {
      event.target.closest(".lot-row").remove();
      if (!$(".lot-row", card)) addLot(card);
      $(".lot-input", card).id = card.dataset.id + "-lot";
    }
    updateLots(card);
    updateCheckEligibility(card);
    atualizarResumo();
    return;
  }
});

function localDateValue(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function localTimeValue(date = new Date()) {
  const hours = String(date.getHours()).padStart(2, "0");
  const minutes = String(date.getMinutes()).padStart(2, "0");
  return `${hours}:${minutes}`;
}

function selectActionPrior(value) {
  document.getElementById("actionPrior").value = value;
  atualizarInfoUsuario();
}

function selectWeighUpRoom(value) {
  document.getElementById("weighUpRoom").value = value;
  atualizarInfoUsuario();
}

function setToday() {
  $("#workDate").value = localDateValue();
  atualizarInfoUsuario();
}

function setCurrentTime(fieldId) {
  const now = new Date();
  if (!$("#workDate").value) $("#workDate").value = localDateValue(now);
  $("#" + fieldId).value = localTimeValue(now);
  calculateTotalTime();
  atualizarInfoUsuario();
}

function calculateTotalTime() {
  const start = $("#startTime").value;
  const finish = $("#finishTime").value;
  if (!start || !finish) {
    $("#totalTime").value = "";
    $("#breakTime").value = "";
    return;
  }

  const toMinutes = (value) => {
    const [h, m] = value.split(":").map(Number);
    return h * 60 + m;
  };
  const startMinute = toMinutes(start);
  let finishMinute = toMinutes(finish);
  if (finishMinute < startMinute) finishMinute += 24 * 60; 

  const grossDuration = finishMinute - startMinute;
  const breakWindows = [
    { name: "Break 1", start: 10 * 60 + 15, end: 10 * 60 + 30 }, 
    { name: "Break 2", start: 13 * 60 + 30, end: 14 * 60 }, 
  ];
  let breakMinutes = 0;
  const usedBreaks = [];

 
  const firstDay = Math.floor(startMinute / 1440);
  const lastDay = Math.floor(finishMinute / 1440);
  for (let day = firstDay; day <= lastDay; day++) {
    for (const pause of breakWindows) {
      const pauseStart = day * 1440 + pause.start;
      const pauseEnd = day * 1440 + pause.end;
      const overlapStart = Math.max(startMinute, pauseStart);
      const overlapEnd = Math.min(finishMinute, pauseEnd);
      const overlap = Math.max(0, overlapEnd - overlapStart);
      if (overlap > 0) {
        breakMinutes += overlap;
        if (!usedBreaks.some((item) => item.name === pause.name)) {
          usedBreaks.push({
            name: pause.name,
            start: Math.max(pause.start, overlapStart - day * 1440),
            end: Math.min(pause.end, overlapEnd - day * 1440),
            minutes: overlap,
          });
        }
      }
    }
  }

  const formatTime = (minute) =>
    `${String(Math.floor(minute / 60) % 24).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
  $("#breakTime").value = usedBreaks.length
    ? usedBreaks
        .map(
          (pause) =>
            `${pause.name} (${formatTime(pause.start)}–${formatTime(pause.end)}, ${pause.minutes} min)`,
        )
        .join("; ")
    : "No break used";

  const netDuration = Math.max(0, grossDuration - breakMinutes);
  const hours = Math.floor(netDuration / 60);
  const minutes = netDuration % 60;
  $("#totalTime").value = `${hours}h ${String(minutes).padStart(2, "0")}m`;
}

function atualizarInfoUsuario() {
  const fields = [
    ["Room", "weighUpRoom"],
    ["Date", "workDate"],
    ["Action", "actionPrior"],
    ["Weighed up by", "weighedUpBy"],
    ["Start", "startTime"],
    ["Finish", "finishTime"],
    ["Total time", "totalTime"],
    ["Mixes/cycle", "totalMixes"],
    ["Break", "breakTime"],
    ["Changeover", "changeoverNotes"],
  ];
  const parts = fields
    .map(([label, id]) => {
      const value = document.getElementById(id).value.trim();
      return value ? `${label}: ${value}` : "";
    })
    .filter(Boolean);
  $("#infoUsuarioRodape").textContent = parts.length
    ? parts.join(" • ")
    : "Enter production details above";
}

function resetarCards() {
  if (
    [...cardsContainer.children].some((card) => dadosCard(card).hasAny) &&
    !confirm("Delete items and production details in the current list only?")
  )
    return;
  cardsContainer.replaceChildren();
  for (let i = 0; i < 3; i++) adicionarNovoCard({ scroll: false });
  for (const id of [
    "weighUpRoom",
    "workDate",
    "actionPrior",
    "weighedUpBy",
    "startTime",
    "finishTime",
    "totalTime",
    "totalMixes",
    "breakTime",
    "changeoverNotes",
  ])
    document.getElementById(id).value = "";
  document
    .querySelectorAll(
      'input[name="roomChoice"], input[name="actionPriorChoice"]',
    )
    .forEach((radio) => (radio.checked = false));
  $("#printContainer").replaceChildren();
  activeRackCard = null;
  selectedRackPosition = "";
  highlightedRackPosition = "";
  renderRack();
  atualizarResumo();
  atualizarInfoUsuario();
}

// Print only partial pack quantities, keeping each batch traceable.
function imprimirRemainderBatch(card) {
  const pack = lerQuantidade($(".pack-size-input", card));
  const lots = lotData(card);
  if (!pack.ok || !lots.matched) return;
  const grouped = new Map();
  for (const e of lots.entries)
    grouped.set(e.lot, (grouped.get(e.lot) || 0) + e.units);
  const partials = [...grouped]
    .map(([lot, units]) => ({ lot, remainder: units % pack.units }))
    .filter((e) => e.remainder > 0);
  if (!partials.length) return;
  const container = $("#printContainer");
  container.replaceChildren();
  for (const e of partials) {
    const label = document.createElement("div");
    label.className = "etiqueta";
    const heading = document.createElement("div");
    heading.className = "etiqueta-titulo";
    heading.textContent = "REMAINDER LABEL";
    label.append(heading);
    const fields = [
      ["Job number:", activeWorksheet?.name || "—"],
      ["Part:", partNumber($(".part-input", card).value)],
      ["Description:", $(".desc-input", card).value.trim()],
      ["Batch:", e.lot],
      ["Remainder:", `${(e.remainder / SCALE).toFixed(5)} KG/L`],
      ["Weigh-up room:", $("#weighUpRoom").value || "—"],
      ["Date:", $("#workDate").value || "—"],
      ["Weighed up by:", $("#weighedUpBy").value.trim() || "—"],
    ];
    for (const [title, value] of fields) {
      const row = document.createElement("div");
      row.className = "etiqueta-campo";
      const caption = document.createElement("span");
      caption.className = "etiqueta-label";
      caption.textContent = title;
      const content = document.createElement("span");
      content.className = "etiqueta-valor";
      content.textContent = value;
      row.append(caption, content);
      label.append(row);
    }
    container.append(label);
  }
  // One consolidated label for the partial quantities of this item.
  if (partials.length > 1) {
    const label = document.createElement("div");
    label.className = "etiqueta etiqueta-total";
    const heading = document.createElement("div");
    heading.className = "etiqueta-titulo";
    heading.textContent = "TOTAL REMAINDER LABEL";
    label.append(heading);
    const addField = (title, value) => {
      const row = document.createElement("div");
      row.className = "etiqueta-campo";
      const caption = document.createElement("span");
      caption.className = "etiqueta-label";
      caption.textContent = title;
      const content = document.createElement("span");
      content.className = "etiqueta-valor";
      content.textContent = value;
      row.append(caption, content);
      label.append(row);
    };
    const weight = (units) =>
      `${Number((units / SCALE).toFixed(5)).toString()} KG/L`;
    addField("Job number:", activeWorksheet?.name || "—");
    addField("Part:", partNumber($(".part-input", card).value));
    addField("Description:", $(".desc-input", card).value.trim());
    const table = document.createElement("table");
    table.className = "remainder-label-table";
    const addRow = (parent, left, right, tag = "td") => {
      const row = document.createElement("tr");
      for (const value of [left, right]) {
        const cell = document.createElement(tag);
        cell.textContent = value;
        row.append(cell);
      }
      parent.append(row);
    };
    addRow(table.createTHead(), "BATCH", "WEIGHT", "th");
    const body = table.createTBody();
    for (const e of partials) addRow(body, e.lot, weight(e.remainder));
    addRow(
      table.createTFoot(),
      "TOTAL",
      weight(partials.reduce((sum, e) => sum + e.remainder, 0)),
    );
    label.append(table);
    addField("Weigh-up room:", $("#weighUpRoom").value || "—");
    addField("Weighed up by:", $("#weighedUpBy").value.trim() || "—");
    addField("Date:", $("#workDate").value || "—");
    container.append(label);
  }
  window.print();
}

function imprimirEtiqueta() {
  const filled = [...cardsContainer.children].filter(
    (card) => dadosCard(card).hasAny,
  );
  if (!filled.length) {
    alert("Enter at least one item before printing.");
    return;
  }
  const invalid = filled.find(
    (card) =>
      !dadosCard(card).valid ||
      !partNumber($(".part-input", card).value) ||
      !lotData(card).matched,
  );
  if (invalid) {
    alert(
      "To print, complete PART NUMBER, QTY and BAG SIZE, and ensure lot quantities match QTY for every item.",
    );
    invalid.scrollIntoView({ behavior: "smooth", block: "center" });
    return;
  }
  const weighedUpBy = $("#weighedUpBy").value.trim() || "________";
  const printContainer = $("#printContainer");
  printContainer.replaceChildren();
  for (const card of filled) {
    const data = dadosCard(card);
    const label = document.createElement("div");
    label.className = "etiqueta";
    const heading = document.createElement("div");
    heading.className = "etiqueta-titulo";
    heading.textContent = "LABEL";
    label.appendChild(heading);
    const campos = [
      ["Job number:", activeWorksheet?.name || "—"],
      ["Weigh-up room:", $("#weighUpRoom").value.trim() || "—"],
      ["Date:", $("#workDate").value || "—"],
      ["Action:", $("#actionPrior").value || "—"],
      ["Weighed up by:", weighedUpBy],
      ["Total time:", $("#totalTime").value || "—"],
      ["Break:", $("#breakTime").value.trim() || "—"],
      ["Part:", partNumber($(".part-input", card).value)],
      ...lotData(card).entries.map((e) => [
        "Batch:",
        `${e.lot} = ${e.units / SCALE} KG/L`,
      ]),
      ["Rack:", $(".rack-location-input", card).value.trim() || "—"],
      ["Bags:", String(data.bags)],
      ["Remainder:", `${(data.restUnits / SCALE).toFixed(5)}`],
    ];
    for (const [title, value] of campos) {
      const row = document.createElement("div");
      row.className = "etiqueta-campo";
      const caption = document.createElement("span");
      caption.className = "etiqueta-label";
      caption.textContent = title;
      const content = document.createElement("span");
      content.className = "etiqueta-valor";
      content.textContent = value;
      row.append(caption, content);
      label.appendChild(row);
    }
    printContainer.appendChild(label);
  }
  window.print();
}

// Rack location registry is stored locally in this browser only.
const RACK_STORAGE_KEY = "bag-calculator-rack-locations-v1";
let selectedRackPosition = "";
let highlightedRackPosition = "";
let activeRackCard = null;
function readRackRegistry() {
  try {
    const value = JSON.parse(localStorage.getItem(RACK_STORAGE_KEY) || "{}");
    return value && typeof value === "object" && !Array.isArray(value)
      ? value
      : {};
  } catch {
    return {};
  }
}
function writeRackRegistry(registry) {
  try {
    localStorage.setItem(RACK_STORAGE_KEY, JSON.stringify(registry));
    return true;
  } catch {
    $("#rackStatus").textContent =
      "Unable to save. Browser storage may be disabled or full.";
    return false;
  }
}
function rackPartKey(part) {
  return partNumberKey(part);
}
const BASE_RACK_CELLS = 12;
function validRackLocation(location) {
  return /^[A-F]-[1-9]\d*-[1-4]$/.test(location.trim().toUpperCase());
}
function rackCode(rack, index) {
  return `${rack}-${Math.floor(index / 4) + 1}-${(index % 4) + 1}`;
}
function rackIndex(location) {
  const match = /^([A-F])-([1-9]\d*)-([1-4])$/.exec(location);
  return match ? (Number(match[2]) - 1) * 4 + Number(match[3]) - 1 : -1;
}
function usedRackLocations(registry) {
  return new Set(
    Object.values(registry)
      .filter((value) => typeof value === "string")
      .map((value) => value.toUpperCase()),
  );
}
function nextFreeLocation(rack, registry, currentPart) {
  const used = new Set(
    Object.entries(registry)
      .filter(([part]) => part !== currentPart)
      .map(([, location]) => String(location).toUpperCase()),
  );
  for (let i = 0; i < 10000; i++) {
    const code = rackCode(rack, i);
    if (!used.has(code)) return code;
  }
  return null;
}
function findItemCard() {
  if (activeRackCard && activeRackCard.isConnected) return activeRackCard;
  const searched = rackPartKey($("#rackSearch").value);
  return (
    [...cardsContainer.children].find(
      (card) =>
        rackPartKey($(".part-input", card).value) === searched && searched,
    ) ||
    [...cardsContainer.children].find((card) => dadosCard(card).hasAny) ||
    cardsContainer.firstElementChild
  );
}
function renderRack() {}
const rackToggle = document.getElementById("rackToggle");
rackToggle.addEventListener("click", () => {
  const panel = document.getElementById("rackPanel");
  const content = document.getElementById("rackContent");
  const collapsed = !content.hidden;
  content.hidden = collapsed;
  panel.classList.toggle("is-collapsed", collapsed);
  rackToggle.setAttribute("aria-expanded", String(!collapsed));
  rackToggle.textContent = collapsed ? "EXPAND +" : "MINIMIZE −";
});

$("#rackSelect").addEventListener("change", () => {
  selectedRackPosition = "";
  renderRack();
  $("#rackStatus").textContent =
    "Enter a location in the worksheet or save for automatic assignment.";
});
cardsContainer.addEventListener("focusin", (event) => {
  const card = event.target.closest(".item-card");
  if (card) activeRackCard = card;
});
$("#rackAssign").addEventListener("click", () => {
  if (!selectedRackPosition) {
    $("#rackStatus").textContent =
      "Find a product first or enter its location in the worksheet.";
    return;
  }
  const card = findItemCard();
  if (!card) return;
  $(".rack-location-input", card).value = selectedRackPosition;
  refreshPickState();
  activeRackCard = card;
  $("#rackStatus").textContent =
    `${selectedRackPosition} assigned to the selected item. Use SAVE ITEM LOCATION to remember it for future searches.`;
  card.scrollIntoView({ behavior: "smooth", block: "center" });
});
$("#rackSave").addEventListener("click", () => {
  const card = findItemCard();
  if (!card) return;
  const part = rackPartKey($(".part-input", card).value);
  if (!part) {
    $("#rackStatus").textContent =
      "Enter a PART NUMBER before saving the product.";
    return;
  }
  const registry = readRackRegistry();
  let location = $(".rack-location-input", card).value.trim().toUpperCase();
  // Keep existing registration on repeated saves, otherwise allocate a new free cell.
  if (!location)
    location = validRackLocation(registry[part] || "")
      ? registry[part]
      : nextFreeLocation($("#rackSelect").value, registry, part);
  if (!location || !validRackLocation(location)) {
    $("#rackStatus").textContent = "No valid rack location available.";
    return;
  }
  const conflict = Object.entries(registry).find(
    ([otherPart, otherLocation]) =>
      otherPart !== part && String(otherLocation).toUpperCase() === location,
  );
  if (conflict) {
    $("#rackStatus").textContent =
      `${location} is already occupied by ${conflict[0]}. Enter another location or clear the RACK LOCATION field for automatic assignment.`;
    return;
  }
  registry[part] = location;
  if (writeRackRegistry(registry)) {
    $(".rack-location-input", card).value = location;
    refreshPickState();
    $("#rackSelect").value = location.split("-")[0];
    selectedRackPosition = location;
    highlightedRackPosition = location;
    renderRack();
    $("#rackStatus").textContent = `Product ${part} saved in ${location}.`;
  }
});
$("#rackFind").addEventListener("click", () => {
  const part = rackPartKey($("#rackSearch").value);
  if (!part) {
    $("#rackStatus").textContent = "Enter a part number to search.";
    return;
  }
  const card = [...cardsContainer.children].find(
    (c) => rackPartKey($(".part-input", c).value) === part,
  );
  const saved = readRackRegistry()[part];
  const location =
    (card && $(".rack-location-input", card).value.trim().toUpperCase()) ||
    saved;
  if (!location || !validRackLocation(location)) {
    $("#rackStatus").textContent = `No saved rack location for ${part}.`;
    return;
  }
  $("#rackSelect").value = location[0];
  selectedRackPosition = location;
  highlightedRackPosition = location;
  renderRack();
  $("#rackStatus").textContent =
    `${part} is located at ${location}${saved ? " (saved on this device)" : " (current item)"}.`;
  if (card) activeRackCard = card;
});
$("#rackSearch").addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    event.preventDefault();
    $("#rackFind").click();
  }
});
$("#rackClear").addEventListener("click", () => {
  const part =
    rackPartKey($("#rackSearch").value) ||
    rackPartKey($(".part-input", findItemCard())?.value || "");
  if (!part) {
    $("#rackStatus").textContent = "Enter a part number first.";
    return;
  }
  const registry = readRackRegistry();
  if (!Object.hasOwn(registry, part)) {
    $("#rackStatus").textContent = `No saved location for ${part}.`;
    return;
  }
  if (!confirm(`Delete the saved rack location for ${part}?`)) return;
  delete registry[part];
  if (writeRackRegistry(registry)) {
    renderRack();
    refreshPickState();
    $("#rackStatus").textContent = `Saved location deleted for ${part}.`;
  }
});
// Checking a card completes that item, highlights its rack cell, and moves to the next item.
// The rack registry remains unchanged; checking is a workflow marker, not inventory removal.
function cardRackLocation(card) {
  const part = rackPartKey($(".part-input", card).value);
  const entered = $(".rack-location-input", card).value.trim().toUpperCase();
  const saved = part ? readRackRegistry()[part] : "";
  const location = entered || saved || "";
  return validRackLocation(location) ? location : "";
}
function refreshPickState() {
  const cards = [...cardsContainer.children];
  const ordered = cards
    .filter((c) => !$(".pick-checkbox", c).checked)
    .concat(cards.filter((c) => $(".pick-checkbox", c).checked));
  if (ordered.some((c, i) => c !== cards[i])) {
    for (const c of ordered) cardsContainer.appendChild(c);
  }
  const next =
    cards.find((c) => dadosCard(c).hasAny && !$(".pick-checkbox", c).checked) ||
    cards.find((c) => !dadosCard(c).hasAny && !$(".pick-checkbox", c).checked);
  for (const card of cards) {
    const done = $(".pick-checkbox", card).checked;
    card.classList.toggle("pick-done", done);
    card.classList.toggle("pick-current", card === next);
  }
}
function processPickCheck(card, checked) {
  const part = rackPartKey($(".part-input", card).value);
  if (checked && !updateCheckEligibility(card)) return;
  if (checked && !part) {
    $(".pick-checkbox", card).checked = false;
    $("#rackStatus").textContent =
      "Enter a PART NUMBER before checking the item.";
    $(".part-input", card).focus();
    return;
  }
  if (checked) {
    const location = cardRackLocation(card);
    if (location) {
      $("#rackSelect").value = location.split("-")[0];
      selectedRackPosition = location;
      highlightedRackPosition = location;
      renderRack();
      $("#rackStatus").textContent =
        `CHECKED: ${part} — located at ${location}.`;
    } else {
      highlightedRackPosition = "";
      renderRack();
      $("#rackStatus").textContent =
        `CHECKED: ${part}. No rack location saved; assign a location to the item.`;
    }
    cardsContainer.appendChild(card);
    const cards = [...cardsContainer.children];
    const remaining = cards.filter(
      (c) => c !== card && !$(".pick-checkbox", c).checked,
    );
    const next =
      remaining.find((c) => dadosCard(c).hasAny) ||
      remaining[0] ||
      adicionarNovoCard({ scroll: false });
    refreshPickState();
    $(".part-input", next).focus({ preventScroll: true });
    next.scrollIntoView({ behavior: "smooth", block: "center" });
  } else {
    ordenarCardsPorQuantidade();
    refreshPickState();
    $("#rackStatus").textContent = `Item ${part || ""} marked as pending.`;
  }
}
cardsContainer.addEventListener("input", (event) => {
  if (event.target.matches(".part-input, .rack-location-input"))
    refreshPickState();
});
renderRack();

atualizarResumo();
atualizarInfoUsuario();
refreshPickState();

// Product catalogue: preserve batch identifiers as text and continuation rows.
let products = new Map();
function parseDelimited(text) {
  text = text.replace(/^\uFEFF/, "");
  const delimiter = text.split(/\r?\n/, 1)[0].includes(";")
    ? ";"
    : text.split(/\r?\n/, 1)[0].includes("\t")
      ? "\t"
      : ",";
  const rows = [];
  let row = [],
    cell = "",
    quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      if (quoted && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = !quoted;
    } else if (!quoted && c === delimiter) {
      row.push(cell);
      cell = "";
    } else if (!quoted && (c === "\n" || c === "\r")) {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  if (quoted) throw Error("Unclosed CSV quotation");
  row.push(cell);
  rows.push(row);
  return rows;
}
// Normalize numeric pack sizes without changing the product or batch identifiers.
function normalizeImportedPack(raw) {
  let value = String(raw ?? "").trim();
  if (/^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(value))
    value = value.replace(/,/g, "");
  else if (/^\d+,\d+$/.test(value))
    value = value.replace(",", ".");
  if (!/^\d+(?:\.\d+)?$/.test(value)) return "";
  if (value.includes(".")) value = value.replace(/0+$/, "").replace(/\.$/, "");
  const qty = lerQuantidade({ value });
  return qty.ok ? String(qty.units / SCALE) : "";
}

function fillImportedPack(card, raw) {
  const value = normalizeImportedPack(raw);
  if (!value) return false;
  $(".pack-size-input", card).value = value;
  // This flag means a valid pack is present, whether imported or typed manually.
  card.dataset.manualPack = "true";
  return true;
}

function packForExistingRow(card, catalogue) {
  const part = partNumberKey($(".part-input", card).value);
  if (!part || $(".pack-size-input", card).value.trim() ||
      card.dataset.manualPack === "true") return false;
  let candidates = [...catalogue.values()].filter((p) => partNumberKey(p.part) === part);
  const desc = $(".desc-input", card).value.trim().toUpperCase();
  const byDescription = candidates.filter((p) => String(p.desc).trim().toUpperCase() === desc);
  if (desc && byDescription.length) candidates = byDescription;
  const base = Number(card.dataset.baseQty);
  const byBase = candidates.filter((p) => Number(p.qty) === base);
  if (base > 0 && byBase.length) candidates = byBase;
  const packs = new Set(candidates.map((p) => normalizeImportedPack(p.pack)).filter(Boolean));
  return packs.size === 1 && fillImportedPack(card, [...packs][0]);
}

function importRows(rows) {
  const norm = (v) => String(v ?? "").trim();
  const header = rows.findIndex(
    (r) =>
      r.some((v) => norm(v).toLowerCase() === "part") &&
      r.some((v) => norm(v).toLowerCase() === "description"),
  );
  if (header < 0) throw Error("Part and Description columns are required");
  const keys = rows[header].map((v) => norm(v).toLowerCase());
  const result = new Map();
  let current;
  let sequence = 0;
  for (const row of rows.slice(header + 1)) {
    const get = (k) => norm(row[keys.indexOf(k)]);
    const part = get("part");
    if (part) {
      current = {
        part,
        desc: get("description"),
        qty: get("qty (kg/l)").replace(/,/g, ""),
        pack: normalizeImportedPack(get("pack size") ||
          get("pack size (kg/l)") || get("pack size (kg)") || get("pack size (l)")),
        comments: get("comments"),
        lots: [],
      };
      result.set(String(++sequence), current);
    }
    const lot = get("lot/batch");
    if (current && lot) {
      const existing = current.lots.find((x) =>
        x.lot.trim().toUpperCase() === lot.toUpperCase());
      const stock = get("on hand");
      if (!existing) current.lots.push({ lot, stock });
      else {
        const previous = requirementStockUnits(existing.stock);
        const incoming = requirementStockUnits(stock);
        if (incoming !== null && (previous === null || incoming < previous))
          existing.stock = stock;
      }
    }
  }
  if (!result.size) throw Error("No products found");
  return result;
}
function updateLists() {
  $("#catalogParts").replaceChildren(
    ...Array.from(products.values(), (p) => new Option(p.desc, p.part)),
  );
  $("#catalogDescriptions").replaceChildren(
    ...Array.from(products.values(), (p) => new Option(p.part, p.desc)),
  );
  $("#catalogStatus").textContent = `${products.size} products available.`;
}
function applyProduct(card, p) {
  $(".part-input", card).value = p.part;
  $(".desc-input", card).value = p.desc;
  setBaseQuantity(card, p.qty);
  $(".pack-size-input", card).value = "";
  delete card.dataset.manualLot;
  delete card.dataset.manualPack;
  fillImportedPack(card, p.pack);
  $(".lot-rows", card).replaceChildren();
  addLot(card);
  $("datalist", card).replaceChildren(
    ...p.lots.map((x) => new Option(`On hand: ${x.stock}`, x.lot)),
  );
  $(".catalog-stock", card).hidden = !p.lots.length;
  $(".catalog-stock", card).replaceChildren(
    ...p.lots.map((x) => {
      const line = document.createElement("div");
      line.textContent = `${x.stock} (${x.lot})`;
      return line;
    }),
  );
  $(".comments-input", card).value = p.comments || "";
  $(".rack-location-input", card).value = "";
  $(".pick-checkbox", card).checked = false;
  updateLots(card);
  updateCheckEligibility(card);
  calcularCard(card);
  if (!bulkImport) refreshPickState();
}
const worksheets = [];
const detailIds = [
  "weighUpRoom",
  "workDate",
  "actionPrior",
  "weighedUpBy",
  "startTime",
  "finishTime",
  "totalTime",
  "totalMixes",
  "breakTime",
  "changeoverNotes",
];
function getDetails() {
  return Object.fromEntries(
    detailIds.map((id) => [id, document.getElementById(id).value]),
  );
}
function setDetails(d) {
  for (const id of detailIds) document.getElementById(id).value = d[id] || "";
  for (const [name, id] of [
    ["roomChoice", "weighUpRoom"],
    ["actionPriorChoice", "actionPrior"],
  ])
    document
      .querySelectorAll('input[name="' + name + '"]')
      .forEach((r) => (r.checked = r.value === d[id]));
  atualizarInfoUsuario();
}
function applySharedFilter() {
  for (const row of cardsContainer.children)
    row.hidden = Boolean(
      $("#onlyShared")?.checked && !row.classList.contains("shared-product"),
    );
}

let activeWorksheet = null;
const partKey = (value) => String(value).trim().toUpperCase();
function highlightSharedProducts() {
  const index = new Map();
  for (const sheet of worksheets) {
    const rows =
      sheet === activeWorksheet ? [...cardsContainer.children] : sheet.rows;
    for (const row of rows) {
      const key = partNumberKey($(".part-input", row).value);
      if (!key) continue;
      if (!index.has(key)) index.set(key, new Set());
      index.get(key).add(sheet);
    }
  }
  for (const sheet of worksheets) {
    const rows =
      sheet === activeWorksheet ? [...cardsContainer.children] : sheet.rows;
    for (const row of rows) {
      const others = [
        ...(index.get(partNumberKey($(".part-input", row).value)) || []),
      ].filter((x) => x !== sheet);
      row.classList.toggle("shared-product", others.length > 0);
      let badge = $(".shared-product-badge", row);
      if (!badge) {
        badge = document.createElement("span");
        badge.className = "shared-product-badge";
        row.cells[0].append(badge);
      }
      badge.hidden = !others.length;
      badge.textContent = others.length
        ? "ALSO IN: " + others.map((x) => x.name).join(", ")
        : "";
    }
  }
  const legend = $("#sharedLegend");
  if (legend) legend.hidden = worksheets.length < 2;
  if ($("#sharedCount"))
    $("#sharedCount").textContent = String(
      [...cardsContainer.children].filter((r) =>
        r.classList.contains("shared-product"),
      ).length,
    );
  applySharedFilter();
}
function updateWorksheetVisibility() {
  for (const selector of [
    ".desk-metrics",
    ".desk-workspace",
    ".summary",
    "#fileTabs",
  ])
    $(selector).hidden = !activeWorksheet;
  $("#noWorksheet").hidden = !!activeWorksheet;
}

// Worksheet names stay strings, so job numbers keep their leading zeroes.
function worksheetNameTaken(name, except = null) {
  const key = name.trim().toUpperCase();
  return worksheets.some((sheet) =>
    sheet !== except && sheet.name.trim().toUpperCase() === key);
}

function suggestWorksheetName(base) {
  const root = base.trim().replace(/[\n\r,;/]+/g, " - ").slice(0, 90) || "Worksheet";
  let name = root;
  let n = 2;
  while (worksheetNameTaken(name)) name = root + " (" + n++ + ")";
  return name;
}

// Keep job numbers as strings and preserve the width of leading zeroes.
function generateSequentialJobNames(first, count) {
  const start = String(first ?? "").trim();
  const total = Number(count);
  if (!/^\d+$/.test(start) || start.length > 100)
    return { error: "Enter a numeric first job number, e.g. 051423." };
  if (!Number.isSafeInteger(total) || total < 1 || total > 100)
    return { error: "Enter a job count from 1 to 100." };
  const names = Array.from({ length: total }, (_, i) =>
    String(BigInt(start) + BigInt(i)).padStart(start.length, "0"));
  return { names };
}

function validateWorksheetNames(raw, sheet = null) {
  const names = sheet
    ? [raw.trim()]
    : raw.split(/[\n\r,;/]+/).map((name) => name.trim()).filter(Boolean);
  if (!names.length || !names[0]) return { error: "Enter at least one job number." };
  if (names.length > 100) return { error: "Enter no more than 100 jobs at once." };
  const seen = new Set();
  for (const name of names) {
    if (name.length > 100) return { error: "Each name must be 100 characters or fewer." };
    if (sheet && /[\n\r]/.test(name)) return { error: "Enter a single tab name." };
    const key = name.toUpperCase();
    if (seen.has(key) || worksheetNameTaken(name, sheet))
      return { error: "Duplicate tab name: " + name };
    seen.add(key);
  }
  return { names };
}

// Independent product data, including stock snapshot and batches, for every job.
function cloneWorksheetProducts(imported) {
  return new Map([...imported].map(([key, p]) => [
    key, { ...p, lots: p.lots.map((lot) => ({ ...lot })) },
  ]));
}

function requestWorksheetName({ initial, source = "", sheet = null }) {
  const dialog = $("#worksheetNameDialog");
  const form = $("#worksheetNameForm");
  const input = $("#worksheetNameInput");
  const error = $("#worksheetNameError");
  const cancel = $("#cancelWorksheetName");
  const sequenceFields = $("#worksheetSequenceFields");
  const first = $("#worksheetFirstJob");
  const count = $("#worksheetJobCount");
  const mixes = $("#worksheetMixesPerJob");
  sequenceFields.hidden = !!sheet;
  for (const field of [first, count, mixes]) field.disabled = !!sheet;
  first.value = /^\d+$/.test(initial) ? initial : "";
  count.value = "1";
  mixes.value = "1";
  $("#worksheetNameTitle").textContent = sheet ? "RENAME WORKSHEET" : "CREATE JOB TABS";
  $("#worksheetNameSource").textContent = sheet ? "Current tab: " + sheet.name : "File: " + source;
  $("#worksheetNameLabel").textContent = sheet ? "TAB NAME / JOB NUMBER" : "JOB NUMBERS";
  $("#worksheetNameHelp").textContent = sheet
    ? "Enter the new name for this tab."
    : "Enter the first Job Number and total to generate a sequence. You can also edit the generated job list manually.";
  $(".worksheet-name-confirm", form).textContent = sheet ? "SAVE NAME" : "CREATE TABS";
  input.rows = sheet ? 1 : 4;
  input.value = initial;
  error.textContent = "";
  input.removeAttribute("aria-invalid");

  return new Promise((resolve) => {
    let result = null;
    const onInput = () => {
      error.textContent = "";
      input.removeAttribute("aria-invalid");
      if (!sheet) {
        const names = input.value.split(/[\n\r,;/]+/).map((n) => n.trim()).filter(Boolean);
        if (names.length) {
          count.value = String(names.length);
          first.value = /^\d+$/.test(names[0]) ? names[0] : "";
        }
      }
    };
    const generate = () => {
      const generated = generateSequentialJobNames(first.value, count.value);
      if (generated.error) {
        error.textContent = generated.error;
        input.value = "";
        return;
      }
      input.value = generated.names.join("\n");
      error.textContent = "";
      input.removeAttribute("aria-invalid");
    };
    const onSubmit = (event) => {
      event.preventDefault();
      const validation = validateWorksheetNames(input.value, sheet);
      if (validation.error) {
        error.textContent = validation.error;
        input.setAttribute("aria-invalid", "true");
        input.focus();
        return;
      }
      if (!sheet) {
        const totalMixes = Number(mixes.value);
        if (!Number.isSafeInteger(totalMixes) || totalMixes < 1) {
          error.textContent = "Enter a positive whole number of mixes per job.";
          mixes.focus();
          return;
        }
        if (Number(count.value) !== validation.names.length) {
          error.textContent = "The generated job list must match the number of job tabs.";
          return;
        }
        result = { names: validation.names, totalMixes: String(totalMixes) };
      } else result = validation.names[0];
      dialog.close();
    };
    const onCancel = () => dialog.close();
    const onClose = () => {
      form.removeEventListener("submit", onSubmit);
      input.removeEventListener("input", onInput);
      first.removeEventListener("input", generate);
      count.removeEventListener("input", generate);
      cancel.removeEventListener("click", onCancel);
      resolve(result);
    };
    form.addEventListener("submit", onSubmit);
    input.addEventListener("input", onInput);
    if (!sheet) {
      first.addEventListener("input", generate);
      count.addEventListener("input", generate);
    }
    cancel.addEventListener("click", onCancel);
    dialog.addEventListener("close", onClose, { once: true });
    dialog.showModal();
    const focus = sheet ? input : first;
    focus.focus();
    focus.select();
  });
}

function renderFileTabs() {
  $("#fileTabButtons").replaceChildren(
    ...worksheets.map((sheet) => {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = sheet.name;
      button.setAttribute("aria-pressed", String(sheet === activeWorksheet));
      button.addEventListener("click", () => activateWorksheet(sheet));
      return button;
    }),
  );
}
function activateWorksheet(sheet) {
  if (sheet !== activeWorksheet) {
    if (activeWorksheet) {
      activeWorksheet.rows = [...cardsContainer.children];
      activeWorksheet.details = getDetails();
    }
    activeRackCard = null;
    selectedRackPosition = "";
    highlightedRackPosition = "";
    activeWorksheet = sheet;
    showAutoNextStatus("");
    products = sheet.products;
    cardsContainer.replaceChildren(...sheet.rows);
    // Backfill older saved worksheets, without changing manually entered sizes.
    for (const card of cardsContainer.children) packForExistingRow(card, sheet.products);
    setDetails(sheet.details || {});
    recalculateMixes();
    renderRack();
    assegurarCardVazio();
    atualizarResumo();
    refreshPickState();
  }
  updateLists();
  renderFileTabs();
  updateWorksheetVisibility();
  highlightSharedProducts();
}
renderFileTabs();
updateWorksheetVisibility();
$("#catalogFile").addEventListener("change", async (e) => {
  const files = [...e.target.files];
  if (!files.length) return;
  e.target.disabled = true;
  const errors = [];
  try {
    for (const file of files) {
      try {
        let rows;
        if (/\.xlsx?$/i.test(file.name)) {
          if (!window.XLSX)
            throw Error(
              "Excel reader unavailable. Connect to internet or export as CSV.",
            );
          const book = XLSX.read(await file.arrayBuffer(), { type: "array" });
          rows = XLSX.utils.sheet_to_json(book.Sheets[book.SheetNames[0]], {
            header: 1,
            raw: false,
            defval: "",
          });
        } else rows = parseDelimited(await file.text());
        const imported = importRows(rows);
        const base = file.name.replace(/\.[^.]+$/, "");
        const setup = await requestWorksheetName({
          initial: suggestWorksheetName(base),
          source: file.name,
        });
        if (setup === null) continue; // Cancel skips this file, not the remaining files.
        const { names, totalMixes } = setup;
        for (const name of names) {
          const sheet = {
            name,
            products: cloneWorksheetProducts(imported),
            rows: [],
            details: { totalMixes },
          };
          worksheets.push(sheet);
          activateWorksheet(sheet);
          $("#importAll").click();
        }
        saveWork();
      } catch (err) {
        errors.push(file.name + ": " + err.message);
      }
    }
    if (errors.length) $("#catalogStatus").textContent = errors.join(" | ");
  } finally {
    e.target.value = "";
    e.target.disabled = false;
  }
});
cardsContainer.addEventListener("change", (e) => {
  if (!e.target.matches(".part-input,.desc-input")) return;
  const card = e.target.closest(".item-card");
  const value = (e.target.matches(".part-input")
    ? partNumber(e.target.value) : e.target.value.trim()).toLowerCase();
  const matches = Array.from(products.values()).filter(
    (p) =>
      (e.target.matches(".part-input") ? p.part : p.desc).toLowerCase() ===
      value,
  );
  if (matches.length === 1) {
    const p = matches[0];
    const other = e.target.matches(".part-input")
      ? $(".desc-input", card)
      : $(".part-input", card);
    if (!other.value.trim())
      other.value = e.target.matches(".part-input") ? p.desc : p.part;
    if (!$(".qty-input", card).value) setBaseQuantity(card, p.qty);
    packForExistingRow(card, products);
    calcularCard(card);
    updateCheckEligibility(card);
  }
});
$("#importAll").addEventListener("click", () => {
  if (!products.size) return;
  if ([...cardsContainer.children].some((c) => dadosCard(c).hasAny)) {
    alert(
      "This list already contains items. Reset it before reloading the source.",
    );
    return;
  }
  bulkImport = true;
  try {
    const fragment = document.createDocumentFragment();
    for (const p of products.values()) {
      const card = criarNovoCard();
      applyProduct(card, p);
      fragment.append(card);
    }
    cardsContainer.replaceChildren(fragment);
  } finally {
    bulkImport = false;
  }
  assegurarCardVazio();
  ordenarCardsPorQuantidade();
  atualizarResumo();
  refreshPickState();
  highlightSharedProducts();
});

cardsContainer.addEventListener("input", (e) => {
  if (e.target.matches(".part-input")) highlightSharedProducts();
});
cardsContainer.addEventListener("change", (e) => {
  if (e.target.matches(".part-input,.desc-input")) highlightSharedProducts();
});
// Observe direct row additions/removals only; badges do not trigger this observer.
new MutationObserver(highlightSharedProducts).observe(cardsContainer, {
  childList: true,
});

// Workspace indicators: derived from existing product rows, without changing calculations.
(function () {
  const body = document.getElementById("cardsContainer");
  function update() {
    const rows = [...body.querySelectorAll(".item-card")].filter(
      (r) => dadosCard(r).hasAny,
    );
    const checked = rows.filter((r) =>
      r.querySelector(".pick-checkbox:checked"),
    ).length;
    const percent = rows.length ? Math.round((checked / rows.length) * 100) : 0;
    document.getElementById("deskCount").textContent = rows.length;
    document.getElementById("deskPending").textContent = rows.length - checked;
    document.getElementById("deskChecked").textContent =
      checked + " / " + rows.length;
    document.getElementById("deskPercent").textContent = percent + "%";
    document.getElementById("deskProgress").value = percent;
  }
  new MutationObserver(update).observe(body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["class"],
  });
  body.addEventListener("change", update);
  body.addEventListener("input", update);
  update();
})();

// Accessible workspace tabs; panels stay mounted to retain form state.
(function () {
  const tabs = [...document.querySelectorAll(".desk-nav [role=tab]")];
  function activate(tab) {
    tabs.forEach((t) => {
      const active = t === tab;
      t.setAttribute("aria-selected", String(active));
      t.tabIndex = active ? 0 : -1;
      document.getElementById(t.getAttribute("aria-controls")).hidden = !active;
    });
  }
  tabs.forEach((tab, i) => {
    tab.addEventListener("click", () => activate(tab));
    tab.addEventListener("keydown", (e) => {
      let n;
      if (e.key === "ArrowRight") n = (i + 1) % tabs.length;
      else if (e.key === "ArrowLeft") n = (i + tabs.length - 1) % tabs.length;
      else if (e.key === "Home") n = 0;
      else if (e.key === "End") n = tabs.length - 1;
      else return;
      e.preventDefault();
      activate(tabs[n]);
      tabs[n].focus();
    });
  });
})();

const SAVE_KEY = "bag-calculator-worksheets-v3";
const rowFields = [
  "part-input",
  "desc-input",
  "qty-input",
  "pack-size-input",
  "comments-input",
  "rack-location-input",
];
function serializeRow(r) {
  return {
    baseQty: r.dataset.baseQty ?? $(".qty-input", r).value,
    fields: rowFields.map((k) => k === "part-input"
      ? partNumber($("." + k, r).value) : $("." + k, r).value),
    missingDismissedPart: r.dataset.missingDismissedPart || "",
    lots: [...r.querySelectorAll(".lot-row")].map((l) => [
      $(".lot-input", l).value,
      $(".lot-qty", l).value,
      l.dataset.autoQty === "true",
    ]),
    stock: [...$(".catalog-stock", r).children].map((x) => x.textContent),
    options: [...$("datalist", r).options].map((o) => [o.text, o.value]),
    manualPack: r.dataset.manualPack,
    checked: $(".pick-checkbox", r).checked,
  };
}
function restoreRow(d) {
  const r = criarNovoCard();
  rowFields.forEach((k, i) => ($("." + k, r).value = d.fields[i] || ""));
  r.dataset.baseQty = d.baseQty ?? d.fields[2] ?? "";
  if (d.missingDismissedPart) r.dataset.missingDismissedPart = d.missingDismissedPart;
  $(".lot-rows", r).replaceChildren();
  for (const [lot, qty, autoQty] of d.lots) {
    const l = addLot(r);
    $(".lot-input", l).value = lot;
    $(".lot-qty", l).value = qty;
    if (autoQty) l.dataset.autoQty = "true";
  }
  if (!$(".lot-row", r)) addLot(r);
  for (const t of d.stock || []) {
    const el = document.createElement("div");
    el.textContent = t;
    $(".catalog-stock", r).append(el);
  }
  $(".catalog-stock", r).hidden = !d.stock?.length;
  for (const [t, v] of d.options || [])
    $("datalist", r).append(new Option(t, v));
  if (d.manualPack) r.dataset.manualPack = d.manualPack;
  updateLots(r);
  updateCheckEligibility(r);
  $(".pick-checkbox", r).checked =
    !!d.checked && !$(".pick-checkbox", r).disabled;
  calcularCard(r);
  return r;
}
function saveWork() {
  try {
    if (activeWorksheet) {
      activeWorksheet.rows = [...cardsContainer.children];
      activeWorksheet.details = getDetails();
    }
    localStorage.setItem(
      SAVE_KEY,
      JSON.stringify({
        active: worksheets.indexOf(activeWorksheet),
        sheets: worksheets.map((s) => ({
          name: s.name,
          details: s.details,
          products: [...s.products],
          rows: s.rows.filter((r) => dadosCard(r).hasAny).map(serializeRow),
        })),
      }),
    );
    $("#saveStatus").textContent = "Saved on this device";
  } catch (e) {
    $("#saveStatus").textContent =
      "Save failed — export your lists before closing.";
  }
}
let saveTimer;
function queueSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveWork, 250);
}
try {
  const saved = JSON.parse(localStorage.getItem(SAVE_KEY) || "null");
  if (saved?.sheets?.length) {
    bulkImport = true;
    for (const s of saved.sheets)
      worksheets.push({
        ...s,
        products: new Map(s.products),
        rows: s.rows.map(restoreRow),
      });
    bulkImport = false;
    activateWorksheet(worksheets[saved.active] || worksheets[0]);
  }
} catch (e) {
  bulkImport = false;
  $("#saveStatus").textContent = "Could not restore saved lists.";
}
document.addEventListener("input", queueSave);
document.addEventListener("change", queueSave);
document.addEventListener("click", queueSave);
new MutationObserver(queueSave).observe(cardsContainer, { childList: true });
window.addEventListener("pagehide", saveWork);
$("#onlyShared").addEventListener("change", applySharedFilter);
$("#renameList").addEventListener("click", async () => {
  const sheet = activeWorksheet;
  if (!sheet) return;
  const name = await requestWorksheetName({ initial: sheet.name, sheet });
  if (name === null || name === sheet.name) return;
  sheet.name = name;
  renderFileTabs();
  highlightSharedProducts();
  renderMaterialRequirements();
  saveWork();
});
$("#closeList").addEventListener("click", () => {
  if (
    !activeWorksheet ||
    !confirm("Close and delete this list from this device?")
  )
    return;
  const i = worksheets.indexOf(activeWorksheet);
  worksheets.splice(i, 1);
  activeWorksheet = null;
  showAutoNextStatus("");
  cardsContainer.replaceChildren();
  products = new Map();
  if (worksheets.length)
    activateWorksheet(worksheets[Math.min(i, worksheets.length - 1)]);
  else {
    setDetails({});
    updateLists();
    renderFileTabs();
    updateWorksheetVisibility();
    highlightSharedProducts();
  }
  saveWork();
});
$("#exportList").addEventListener("click", () => {
  if (!activeWorksheet) return;
  if (!window.XLSX) {
    alert("Excel library unavailable. Connect to the internet.");
    return;
  }
  const rows = [
    [
      "Part",
      "Description",
      "Qty (KG/L)",
      "Total Bags",
      "Remainder",
      "Pack Size",
      "Lot/Batch",
      "Lot Qty",
      "Comments",
      "Rack Location",
      "Checked",
    ],
  ];
  for (const r of cardsContainer.children) {
    if (!dadosCard(r).hasAny) continue;
    const d = serializeRow(r);
    for (const [lot, qty] of d.lots.length ? d.lots : [["", ""]])
      rows.push([
        d.fields[0],
        d.fields[1],
        d.fields[2],
        $(".total-bags-input", r).value,
        $(".resto-input", r).value,
        d.fields[3],
        lot,
        qty,
        d.fields[4],
        d.fields[5],
        d.checked ? "YES" : "NO",
      ]);
  }
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), "Products");
  XLSX.utils.book_append_sheet(
    book,
    XLSX.utils.aoa_to_sheet(Object.entries(getDetails())),
    "Production",
  );
  XLSX.writeFile(book, activeWorksheet.name + "-completed.xlsx");
});

// Stock is derived from the imported snapshot, never decremented in storage.
// Allocations are previews until the operator checks the item.
function stockKey(part, lot) {
  return JSON.stringify([partNumberKey(part), partKey(lot)]);
}
function sharedJobInventory(exclude = null) {
  const stock = new Map(), used = new Map();
  for (const sheet of worksheets) {
    for (const product of sheet.products.values()) {
      for (const lot of product.lots || []) {
        const units = requirementStockUnits(lot.stock);
        if (!partKey(lot.lot) || units === null) continue;
        const k = stockKey(product.part, lot.lot);
        stock.set(k, stock.has(k) ? Math.min(stock.get(k), units) : units);
      }
    }
    const rows = sheet === activeWorksheet ? [...cardsContainer.children] : sheet.rows;
    for (const row of rows) {
      if (row === exclude) continue;
      for (const entry of lotData(row).entries) {
        const k = stockKey($(".part-input", row).value, entry.lot);
        used.set(k, (used.get(k) || 0) + entry.units);
      }
    }
  }
  return { stock, used };
}
function suggestBatchQuantity(required, otherTotal, available) {
  const remaining = Math.max(0, required - otherTotal);
  return available === null ? remaining : Math.min(remaining, Math.max(0, available));
}

function autoFillBatchQuantity(card, row, allowUnknown = false) {
  if (!row) return;
  const field = $(".lot-qty", row);
  // Never overwrite a quantity the operator has manually entered.
  if (field.value.trim() && row.dataset.autoQty !== "true") return;
  const part = partNumber($(".part-input", card).value);
  const batch = $(".lot-input", row).value.trim();
  const required = lerQuantidade($(".qty-input", card));
  const clear = () => {
    field.value = "";
    field.removeAttribute("title");
    delete row.dataset.autoQty;
  };
  if (!part || !batch || !required.ok) { clear(); return; }

  const { stock, used } = sharedJobInventory(card);
  const k = stockKey(part, batch);
  const known = stock.has(k);
  if (!known && !allowUnknown) { clear(); return; }

  let otherTotal = 0, sameBatchTotal = 0;
  for (const other of card.querySelectorAll(".lot-row")) {
    if (other === row) continue;
    const otherBatch = $(".lot-input", other).value.trim();
    const q = lerQuantidade($(".lot-qty", other));
    if (!otherBatch || !q.ok) continue;
    otherTotal += q.units;
    if (stockKey(part, otherBatch) === k) sameBatchTotal += q.units;
  }
  const available = known
    ? stock.get(k) - (used.get(k) || 0) - sameBatchTotal
    : null;
  const units = suggestBatchQuantity(required.units, otherTotal, available);
  if (units <= 0) { clear(); return; }
  field.value = String(units / SCALE);
  row.dataset.autoQty = "true";
  field.title = known
    ? "Suggested quantity based on the remaining demand and batch stock. Verify before checking."
    : "Suggested remaining demand only — stock unknown. Verify actual batch stock before checking.";
}

function canCheckSharedStock(card) {
  const part = $(".part-input", card).value;
  const { stock, used } = sharedJobInventory();
  return lotData(card).entries.every((entry) => {
    const k = stockKey(part, entry.lot);
    return !stock.has(k) || (used.get(k) || 0) <= stock.get(k);
  });
}

// Pre-fill only batches used in the previous job, within known remaining stock.
// Unknown or insufficient stock is left for the operator to resolve manually.
function planNextJobLots(part, sourceLots, required, stock, used) {
  let remaining = required;
  const entries = [], unknownLots = [], seen = new Set();
  for (const source of sourceLots) {
    const k = stockKey(part, source.lot);
    if (seen.has(k)) continue;
    seen.add(k);
    if (!stock.has(k)) {
      unknownLots.push(source.lot);
      continue;
    }
    const available = Math.max(0, stock.get(k) - (used.get(k) || 0));
    const units = Math.min(remaining, available);
    if (units > 0) entries.push({ lot: source.lot, units });
    remaining -= units;
    if (!remaining) break;
  }
  if (remaining > 0)
    entries.push({ lot: unknownLots[0] || "", units: null });
  return { entries, remaining };
}
function showAutoNextStatus(message) {
  const status = $("#autoNextStatus");
  status.textContent = message;
  status.hidden = !message;
}
function findNextJobItem(currentSheet, part) {
  const from = worksheets.indexOf(currentSheet);
  if (from < 0) return null;
  for (let offset = 1; offset < worksheets.length; offset++) {
    const sheet = worksheets[(from + offset) % worksheets.length];
    const card = sheet.rows.find((row) =>
      partNumberKey($(".part-input", row).value) === part &&
      !$(".pick-checkbox", row).checked);
    if (card) return { sheet, card };
  }
  return null;
}
function advanceToNextJob(source) {
  const part = partNumberKey($(".part-input", source).value);
  if (!part || !$(".pick-checkbox", source).checked) return;
  const next = findNextJobItem(activeWorksheet, part);
  if (!next) {
    showAutoNextStatus("");
    return;
  }
  const previous = activeWorksheet.name;
  const sourceLots = lotData(source).entries;
  const sourcePack = $(".pack-size-input", source).value;
  const sourceRack = cardRackLocation(source);
  const target = next.card;

  activateWorksheet(next.sheet);
  const pack = $(".pack-size-input", target);
  if (!pack.value.trim() && sourcePack) {
    pack.value = sourcePack;
    // Auto-filled pack is eligible, but the operator still confirms the item manually.
    target.dataset.manualPack = "true";
  }
  const rack = $(".rack-location-input", target);
  if (!rack.value.trim() && sourceRack) rack.value = sourceRack;
  const alreadyEntered = [...target.querySelectorAll(".lot-row")].some((row) =>
    $(".lot-input", row).value.trim() || $(".lot-qty", row).value.trim());
  const qty = lerQuantidade($(".qty-input", target));
  if (!alreadyEntered && qty.ok) {
    const { stock, used } = sharedJobInventory(target);
    const plan = planNextJobLots(part, sourceLots, qty.units, stock, used);
    $(".lot-rows", target).replaceChildren();
    for (const entry of plan.entries) {
      const row = addLot(target);
      $(".lot-input", row).value = entry.lot;
      $(".lot-qty", row).value = entry.units === null ? "" : String(entry.units / SCALE);
      if (entry.units !== null) row.dataset.autoQty = "true";
    }
    if (!$(".lot-row", target)) addLot(target);
  }
  $(".pick-checkbox", target).checked = false;
  updateLots(target);
  updateCheckEligibility(target);
  calcularCard(target);
  refreshPickState();
  refreshStock();
  for (const row of cardsContainer.children)
    row.classList.toggle("pick-current", row === target);
  const ready = !$(".pick-checkbox", target).disabled;
  showAutoNextStatus(next.sheet.name + " · " + part + " — " +
    (ready ? "Details ready from " + previous + ". Verify and check manually."
      : "Details copied from " + previous + ". Complete or review lot quantities before checking."));
  const focus = ready ? $(".pick-checkbox", target) :
    [...target.querySelectorAll(".lot-row")].map((row) => $(".lot-qty", row)).find((el) => !el.value) ||
    $(".pack-size-input", target);
  focus.focus({ preventScroll: true });
  target.scrollIntoView({ behavior: "smooth", block: "center" });
  saveWork();
}

function refreshStock() {
  if (!activeWorksheet) return;
  const key = stockKey;
  const { stock, used } = sharedJobInventory();
  const rows = [...cardsContainer.children];
  const fmt = (n) => String(n / SCALE);
  for (const r of rows) {
    const part = $(".part-input", r).value,
      d = lotData(r);
    const lots = new Map();
    for (const p of activeWorksheet.products.values())
      if (partNumberKey(p.part) === partNumberKey(part))
        for (const l of p.lots) lots.set(partKey(l.lot), l.lot);
    for (const e of d.entries) lots.set(partKey(e.lot), e.lot);
    const box = $(".catalog-stock", r);
    // Keep original stock text intact for legacy serialization.
    box.hidden = true;
    let view = $(".stock-live", r);
    if (!view) {
      view = document.createElement("div");
      view.className = "stock-live";
      box.after(view);
    }
    const lines = [];
    let available = 0,
      unknown = false,
      shortage = 0;
    for (const lot of lots.values()) {
      const k = key(part, lot),
        initial = stock.get(k),
        consumed = used.get(k) || 0;
      const line = document.createElement("div");
      if (initial === undefined) {
        unknown = true;
        line.textContent = lot + ": STOCK UNKNOWN";
        line.className = "stock-warning";
      } else {
        const remaining = Math.max(0, initial - consumed);
        available += remaining;
        shortage += Math.max(0, consumed - initial);
        // Hide depleted batches; keep genuine over-allocation warnings visible.
        if (consumed > initial) {
          line.className = "stock-warning";
          line.textContent = lot + " · REPLENISH " + fmt(consumed - initial) + " KG/L";
        } else if (!remaining) {
          continue;
        } else {
          line.textContent = fmt(remaining) + " (" + lot + ")";
        }
      }
      lines.push(line);
    }
    const missing = d.qty.ok ? Math.max(0, d.qty.units - d.total) : 0;
    if (lots.size && !unknown && missing > available) {
      const line = document.createElement("div");
      line.className = "stock-warning";
      line.textContent =
        "REPLENISH REQUIRED — " + fmt(missing - available) + " KG/L";
      lines.push(line);
    }
    view.replaceChildren(...lines);
    view.hidden = !lines.length;
    const check = $(".pick-checkbox", r);
    if (
      d.entries.some((e) => {
        const k = key(part, e.lot);
        return stock.has(k) && (used.get(k) || 0) > stock.get(k);
      }) &&
      !check.checked
    ) {
      check.disabled = true;
      check.title = "Insufficient batch stock — replenish or change allocation";
    } else if (!check.checked) updateCheckEligibility(r);
  }
}
// Run after the existing handlers, including worksheet switching and restoration.
let stockQueued = false;
function queueStock() {
  if (stockQueued) return;
  stockQueued = true;
  queueMicrotask(() => {
    stockQueued = false;
    refreshStock();
  });
}
document.addEventListener("input", queueStock);
document.addEventListener("change", queueStock);
document.addEventListener("click", queueStock);
new MutationObserver(queueStock).observe(cardsContainer, { childList: true });
queueStock();

$("#totalMixes").addEventListener("change", recalculateMixes);

// Material requirements: aggregate production demand, independently of bag size
// and picking progress. Inventory is an imported snapshot, not a live balance.
function requirementStockUnits(value) {
  const raw = String(value ?? "").trim().replace(/,/g, "");
  const number = Number(raw);
  const units = Math.round(number * SCALE);
  return raw && Number.isFinite(number) && number >= 0 &&
    Number.isSafeInteger(units) ? units : null;
}

function collectMaterialRequirements(sheets) {
  const materials = new Map();
  const stockByPart = new Map();
  const lotLabels = new Map();
  let unassigned = 0;
  for (const sheet of sheets) {
    for (const product of sheet.products.values()) {
      const key = partNumberKey(product.part);
      if (!key) continue;
      if (!stockByPart.has(key)) stockByPart.set(key, new Map());
      const lots = stockByPart.get(key);
      for (const lot of product.lots || []) {
        const batch = partKey(lot.lot);
        if (!batch) continue;
        const labelKey = stockKey(product.part, lot.lot);
        if (!lotLabels.has(labelKey)) lotLabels.set(labelKey, lot.lot);
        const units = requirementStockUnits(lot.stock);
        const previous = lots.get(batch);
        if (units === null) {
          if (!lots.has(batch)) lots.set(batch, null);
        } else {
          lots.set(batch, previous == null ? units : Math.min(previous, units));
        }
      }
    }

    const rows = sheet === activeWorksheet ? [...cardsContainer.children] : sheet.rows;
    for (const row of rows) {
      const part = partNumber($(".part-input", row).value);
      const description = $(".desc-input", row).value.trim();
      const qtyInput = $(".qty-input", row);
      if (!part) {
        if (description || qtyInput.value.trim()) unassigned++;
        continue;
      }
      const key = partNumberKey(part);
      const qty = lerQuantidade(qtyInput);
      if (!materials.has(key)) {
        materials.set(key, { part, description, required: 0, invalid: false });
      }
      const material = materials.get(key);
      if (!material.description) material.description = description;
      if (qty.ok && Number.isSafeInteger(material.required + qty.units)) {
        material.required += qty.units;
      } else {
        material.invalid = true;
      }
    }
  }

  const result = [...materials.entries()].map(([key, material]) => {
    const lots = stockByPart.get(key) || new Map();
    let onHand = 0;
    let stockUnknown = !lots.size;
    for (const units of lots.values()) {
      if (units === null || !Number.isSafeInteger(onHand + units)) {
        stockUnknown = true;
      } else {
        onHand += units;
      }
    }
    const shortage = material.required - onHand;
    const status = material.invalid ? "VERIFY QTY"
      : stockUnknown && shortage > 0 ? "VERIFY STOCK"
      : shortage > 0 ? "MISSING" : "AVAILABLE";
    return {
      ...material,
      onHand,
      lots: [...lots].map(([batch, units]) => ({
        lot: lotLabels.get(stockKey(material.part, batch)) || batch,
        units,
      })),
      stockUnknown,
      shortage: material.invalid || (stockUnknown && shortage > 0)
        ? null : Math.max(0, shortage),
      status,
    };
  });

  const priority = { MISSING: 0, "VERIFY STOCK": 1, "VERIFY QTY": 1, AVAILABLE: 2 };
  result.sort((a, b) => priority[a.status] - priority[b.status] ||
    a.part.localeCompare(b.part, undefined, { numeric: true }));
  return { materials: result, unassigned };
}

// Allow deletion of MISSING directly from the input. Deleting any part of
// the suffix removes the complete annotation, never the material number.
function isMissingSuffixDeletion(base, value) {
  if (!base) return false;
  const raw = String(value).trim();
  if (raw.toUpperCase() === base.toUpperCase()) return true;
  if (!raw.toUpperCase().startsWith(base.toUpperCase())) return false;
  const suffix = raw.slice(base.length).trim().toUpperCase();
  if (raw.toUpperCase() === base.toUpperCase() + "MISSING") return true;
  if (!raw.toUpperCase().startsWith(base.toUpperCase() + " ")) return false;
  // Also recognize deleting a middle letter from the displayed suffix.
  let index = 0;
  for (const letter of "MISSING") if (letter === suffix[index]) index++;
  return suffix.length < "MISSING".length && index === suffix.length;
}
function clearMissingInput(row) {
  const input = $(".part-input", row);
  input.classList.remove("part-input-missing");
  input.removeAttribute("title");
  delete row.dataset.missingShownPart;
}
function handlePartMissingEdit(row) {
  const input = $(".part-input", row);
  const base = row.dataset.missingShownPart;
  if (base && isMissingSuffixDeletion(base, input.value)) {
    const key = partNumberKey(base);
    // Material replenishment acknowledgement applies to the matching rows
    // in the already imported jobs, without changing the imported stock.
    for (const sheet of worksheets) {
      const rows = sheet === activeWorksheet ? [...cardsContainer.children] : sheet.rows;
      for (const other of rows) {
        const field = $(".part-input", other);
        if (other !== row && partNumberKey(field.value) !== key) continue;
        other.dataset.missingDismissedPart = key;
        field.value = other === row ? base : partNumber(field.value);
        clearMissingInput(other);
      }
    }
    input.value = base;
    row.dataset.missingDismissedPart = key;
    clearMissingInput(row);
    return;
  }
  if (base && partNumberKey(input.value) !== partNumberKey(base)) {
    const clean = partNumber(input.value);
    if (clean !== input.value.trim()) input.value = clean;
    clearMissingInput(row);
  }
  if (row.dataset.missingDismissedPart &&
      row.dataset.missingDismissedPart !== partNumberKey(input.value))
    delete row.dataset.missingDismissedPart;
}

// The input displays the status but calculations, labels and exports
// continue to use only the underlying Part Number.
function updateWorksheetMissingInputs(materials, all) {
  const missing = new Map(materials
    .filter((material) => material.status === "MISSING")
    .map((material) => [partNumberKey(material.part), material]));
  const scope = all ? "All imported worksheets" : "Current worksheet";
  for (const row of cardsContainer.children) {
    const input = $(".part-input", row);
    const part = partNumber(input.value);
    const key = partNumberKey(part);
    const material = missing.get(key);
    if (!material) {
      if (row.dataset.missingShownPart) input.value = part;
      clearMissingInput(row);
      // Clear acknowledgements only when the all-jobs view verifies resolution.
      if (all) delete row.dataset.missingDismissedPart;
      continue;
    }
    if (row.dataset.missingDismissedPart === key) continue;
    // Do not insert text mid-typing in a plain, focused Part input.
    if (document.activeElement === input && !row.dataset.missingShownPart) continue;
    const display = part + " MISSING";
    if (input.value !== display) input.value = display;
    row.dataset.missingShownPart = part;
    input.classList.add("part-input-missing");
    input.title = String(material.shortage / SCALE) + " KG/L missing — " + scope +
      ". Delete MISSING after replenishing.";
  }
}

// Material edits are shared by all jobs. Allocated batch identifiers are locked
// to preserve traceability; stock quantities can still be corrected or replenished.
function worksheetRows(sheet) {
  return sheet === activeWorksheet ? [...cardsContainer.children] : sheet.rows;
}

function materialEditDetails(part) {
  const key = partNumberKey(part);
  const lots = new Map();
  const { stock, used } = sharedJobInventory();
  for (const sheet of worksheets) {
    for (const product of sheet.products.values()) {
      if (partNumberKey(product.part) !== key) continue;
      for (const batch of product.lots || []) {
        const k = stockKey(part, batch.lot);
        if (!partKey(batch.lot) || lots.has(k)) continue;
        lots.set(k, { lot: batch.lot, units: stock.has(k) ? stock.get(k) : null,
          allocated: used.get(k) || 0 });
      }
    }
    for (const row of worksheetRows(sheet)) {
      if (partNumberKey($(".part-input", row).value) !== key) continue;
      for (const entry of lotData(row).entries) {
        const k = stockKey(part, entry.lot);
        if (!lots.has(k)) lots.set(k, { lot: entry.lot,
          units: stock.has(k) ? stock.get(k) : null, allocated: used.get(k) || 0 });
      }
    }
  }
  return [...lots.values()];
}

function validateMaterialEdit(oldPart, newPart, lots, previousLots) {
  const oldKey = partNumberKey(oldPart), newKey = partNumberKey(newPart);
  if (!newKey) return "Enter a Part Number.";
  if (newPart !== partNumber(newPart)) return "Enter the Part Number without MISSING.";
  if (newKey !== oldKey) {
    for (const sheet of worksheets) {
      if ([...sheet.products.values()].some((p) => partNumberKey(p.part) === newKey) ||
          worksheetRows(sheet).some((r) => partNumberKey($(".part-input", r).value) === newKey))
        return "That Part Number already exists.";
      if (worksheetRows(sheet).some((r) => partNumberKey($(".part-input", r).value) === oldKey &&
        $(".pick-checkbox", r).checked))
        return "The Part Number cannot be changed while a matching item is checked.";
    }
  }
  const seen = new Set();
  for (const entry of lots) {
    const key = partKey(entry.lot);
    if (!key) return "Enter a batch number for each stock quantity.";
    if (seen.has(key)) return "Duplicate batch number: " + entry.lot;
    seen.add(key);
    if (entry.stock !== "" && !/^\d+(?:\.\d{1,5})?$/.test(entry.stock))
      return "Enter a non-negative stock quantity with up to 5 decimal places.";
    if (entry.stock !== "" && requirementStockUnits(entry.stock) === null)
      return "Invalid stock quantity for batch " + entry.lot + ".";
  }
  for (const original of previousLots) {
    if (original.allocated > 0 && !seen.has(partKey(original.lot)))
      return "Batch " + original.lot + " already has allocations and cannot be removed or renamed.";
  }
  return "";
}

function applyMaterialEdit(oldPart, newPart, description, lots) {
  const oldKey = partNumberKey(oldPart);
  for (const sheet of worksheets) {
    const matches = worksheetRows(sheet).filter((row) =>
      partNumberKey($(".part-input", row).value) === oldKey);
    const productsForPart = [...sheet.products.values()].filter((p) =>
      partNumberKey(p.part) === oldKey);
    if (!matches.length && !productsForPart.length) continue;
    // A manually added material also needs a catalogue stock record.
    if (!productsForPart.length) {
      let key = "manual-" + newPart, n = 2;
      while (sheet.products.has(key)) key = "manual-" + newPart + "-" + n++;
      const p = { part: newPart, desc: description,
        qty: matches[0]?.dataset.baseQty || "", pack: "", comments: "", lots: [] };
      sheet.products.set(key, p);
      productsForPart.push(p);
    }
    for (const product of productsForPart) {
      product.part = newPart;
      product.desc = description;
      product.lots = lots.map((l) => ({ lot: l.lot, stock: l.stock }));
    }
    for (const row of matches) {
      $(".part-input", row).value = newPart;
      $(".desc-input", row).value = description;
      clearMissingInput(row);
      delete row.dataset.missingDismissedPart;
      $("datalist", row).replaceChildren(...lots.map((l) =>
        new Option("On hand: " + (l.stock === "" ? "Unknown" : l.stock), l.lot)));
      const stock = $(".catalog-stock", row);
      stock.replaceChildren(...lots.map((l) => {
        const node = document.createElement("div");
        node.textContent = (l.stock === "" ? "Unknown" : l.stock) + " (" + l.lot + ")";
        return node;
      }));
      stock.hidden = !lots.length;
    }
  }
}

let materialEditState = null;
function addMaterialEditBatch(entry = { lot: "", units: null, allocated: 0 }) {
  const row = document.createElement("div");
  row.className = "material-edit-lot";
  const lot = document.createElement("input");
  lot.type = "text";
  lot.placeholder = "Batch number";
  lot.value = entry.lot;
  lot.className = "material-edit-batch";
  lot.setAttribute("aria-label", "Lot / Batch");
  lot.readOnly = entry.allocated > 0;
  const stock = document.createElement("input");
  stock.type = "number";
  stock.min = "0";
  stock.step = "0.00001";
  stock.placeholder = "Unknown";
  stock.value = entry.units === null ? "" : String(entry.units / SCALE);
  stock.className = "material-edit-stock";
  stock.setAttribute("aria-label", "On Hand KG/L");
  const allocated = document.createElement("span");
  allocated.textContent = String(entry.allocated / SCALE);
  const remove = document.createElement("button");
  remove.type = "button";
  remove.textContent = "×";
  remove.setAttribute("aria-label", "Remove batch");
  remove.disabled = entry.allocated > 0;
  remove.addEventListener("click", () => row.remove());
  row.append(lot, stock, allocated, remove);
  $("#materialEditLots").append(row);
  return lot;
}

function openMaterialEdit(material) {
  const previousLots = materialEditDetails(material.part);
  materialEditState = { oldPart: material.part, previousLots };
  $("#materialEditPart").value = material.part;
  $("#materialEditDescription").value = material.description;
  $("#materialEditError").textContent = "";
  $("#materialEditLots").replaceChildren();
  for (const entry of previousLots) addMaterialEditBatch(entry);
  if (!previousLots.length) addMaterialEditBatch();
  $("#materialEditDialog").showModal();
}
$("#materialEditAddLot").addEventListener("click", () => addMaterialEditBatch().focus());
$("#materialEditCancel").addEventListener("click", () => $("#materialEditDialog").close());
$("#materialEditDialog").addEventListener("close", () => { materialEditState = null; });
$("#materialEditForm").addEventListener("submit", (event) => {
  event.preventDefault();
  if (!materialEditState) return;
  const { oldPart, previousLots } = materialEditState;
  const newPart = $("#materialEditPart").value.trim();
  const description = $("#materialEditDescription").value.trim();
  const lots = [...$("#materialEditLots").children].map((row) => ({
    lot: $(".material-edit-batch", row).value.trim(),
    stock: $(".material-edit-stock", row).value.trim(),
  })).filter((entry) => entry.lot || entry.stock !== "");
  const error = validateMaterialEdit(oldPart, newPart, lots, previousLots);
  if (error) { $("#materialEditError").textContent = error; return; }
  applyMaterialEdit(oldPart, newPart, description, lots);
  updateLists();
  highlightSharedProducts();
  refreshStock();
  renderMaterialRequirements();
  saveWork();
  $("#materialEditDialog").close();
});

function renderMaterialRequirements() {
  const all = $("#requirementsScope").value === "all";
  const sheets = all ? worksheets : activeWorksheet ? [activeWorksheet] : [];
  const { materials, unassigned } = collectMaterialRequirements(sheets);
  updateWorksheetMissingInputs(materials, all);
  const count = (status) => materials.filter((m) => m.status === status).length;
  $("#requirementsCount").textContent = materials.length;
  $("#requirementsAvailable").textContent = count("AVAILABLE");
  $("#requirementsShortages").textContent = count("MISSING");
  $("#requirementsUnknown").textContent = materials.length - count("AVAILABLE") - count("MISSING");
  const scopeText = all
    ? sheets.length + " worksheet(s)"
    : activeWorksheet?.name || "No worksheet selected";
  $("#requirementsContext").textContent = scopeText +
    (unassigned ? " · " + unassigned + " line(s) missing a Part Number; not included." : "");

  const filter = $("#requirementsFilter").value;
  const visible = materials.filter((m) => filter === "all" ||
    (filter === "shortage" ? m.status === "MISSING" : m.status !== "AVAILABLE"));
  const body = $("#requirementsBody");
  const fmt = (units) => (units / SCALE).toFixed(5).replace(/\.?0+$/, "") || "0";
  const rows = visible.map((m) => {
    const row = document.createElement("tr");
    row.dataset.status = m.status;
    const availableText = m.stockUnknown
      ? (m.onHand ? "≥ " + fmt(m.onHand) : "Unknown")
      : fmt(m.onHand);
    for (const value of [
      m.part,
      m.description || "—",
      m.invalid ? (m.required ? "≥ " + fmt(m.required) + " (verify)" : "Unknown") : fmt(m.required),
      availableText,
      m.lots.length ? m.lots.map((l) => l.lot + " (" +
        (l.units === null ? "Unknown" : fmt(l.units)) + ")").join("\n") : "—",
      m.shortage === null ? "—" : fmt(m.shortage),
      m.status,
    ]) {
      const cell = document.createElement("td");
      cell.textContent = value;
      row.append(cell);
    }
    const actions = document.createElement("td");
    const edit = document.createElement("button");
    edit.type = "button";
    edit.className = "material-edit-button";
    edit.textContent = "EDIT";
    edit.setAttribute("aria-label", "Edit material " + m.part);
    edit.addEventListener("click", () => openMaterialEdit(m));
    actions.append(edit);
    row.append(actions);
    return row;
  });
  if (!rows.length) {
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.colSpan = 8;
    cell.className = "requirements-empty";
    cell.textContent = !sheets.length
      ? "Import a worksheet to view material requirements."
      : !materials.length ? "No material lines in this selection."
      : "No materials match this filter.";
    row.append(cell);
    rows.push(row);
  }
  body.replaceChildren(...rows);
}

let requirementsQueued = false;
function queueMaterialRequirements() {
  if (requirementsQueued) return;
  requirementsQueued = true;
  queueMicrotask(() => {
    requirementsQueued = false;
    renderMaterialRequirements();
  });
}
// Update after existing worksheet, mix, import, reset and editing handlers.
document.addEventListener("input", queueMaterialRequirements);
document.addEventListener("change", queueMaterialRequirements);
document.addEventListener("click", queueMaterialRequirements);
new MutationObserver(queueMaterialRequirements).observe(cardsContainer, { childList: true });
renderMaterialRequirements();
