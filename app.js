const DB_NAME = "cam-interventions-db";
const DB_VERSION = 2;
const RECORD_STORE_NAME = "records";
const STUDENT_STORE_NAME = "students";

const form = document.querySelector("#interventionForm");
const recordList = document.querySelector("#recordList");
const template = document.querySelector("#recordTemplate");
const searchInput = document.querySelector("#searchInput");
const clearFormButton = document.querySelector("#clearFormButton");
const groupFilter = document.querySelector("#groupFilter");
const studentFilter = document.querySelector("#studentFilter");
const monthFilter = document.querySelector("#monthFilter");
const reportStudentFilter = document.querySelector("#reportStudentFilter");
const reportMonthFilter = document.querySelector("#reportMonthFilter");
const generateReportButton = document.querySelector("#generateReportButton");
const autoReport = document.querySelector("#autoReport");
const autoReportContent = document.querySelector("#autoReportContent");
const groupInput = document.querySelector("#group");
const studentNameInput = document.querySelector("#studentName");
const rosterViewGroup = document.querySelector("#rosterViewGroup");

const totalCount = document.querySelector("#totalCount");
const studentCount = document.querySelector("#studentCount");
const todayCount = document.querySelector("#todayCount");
const statusMessage = document.querySelector("#statusMessage");

const exportCsvButton = document.querySelector("#exportCsvButton");
const exportJsonButton = document.querySelector("#exportJsonButton");
const exportWordButton = document.querySelector("#exportWordButton");
const importJsonInput = document.querySelector("#importJsonInput");

const studentRosterForm = document.querySelector("#studentRosterForm");
const rosterGroupInput = document.querySelector("#rosterGroup");
const rosterStudentNameInput = document.querySelector("#rosterStudentName");
const studentRosterList = document.querySelector("#studentRosterList");

let db, records = [], students = [], editingRecordId = null;
init();

async function init() {
  db = await openDatabase();
  records = await loadRecords();
  students = await loadStudents();
  if (form.date) form.date.valueAsDate = new Date();
  bindEvents();
  render();
}

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(RECORD_STORE_NAME)) database.createObjectStore(RECORD_STORE_NAME, { keyPath: "id" });
      if (!database.objectStoreNames.contains(STUDENT_STORE_NAME)) database.createObjectStore(STUDENT_STORE_NAME, { keyPath: "id" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function buildStudent(group, name) { return { id: `${group}::${name}`, group: cleanText(group), name: cleanText(name) }; }
function saveStudent(student) { return txPut(STUDENT_STORE_NAME, student); }
function saveRecord(record) { return txPut(RECORD_STORE_NAME, record); }
function deleteStudentById(id) { return txDelete(STUDENT_STORE_NAME, id); }
function deleteRecordById(id) { return txDelete(RECORD_STORE_NAME, id); }
function loadStudents() { return txGetAll(STUDENT_STORE_NAME); }
function loadRecords() { return txGetAll(RECORD_STORE_NAME); }
function createId() { return `${Date.now()}-${Math.random().toString(16).slice(2)}`; }

function txPut(storeName, value) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readwrite");
    tx.objectStore(storeName).put(value);
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
}
function txDelete(storeName, key) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readwrite");
    tx.objectStore(storeName).delete(key);
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
}
function txGetAll(storeName) {
  return new Promise((resolve, reject) => {
    const request = db.transaction(storeName, "readonly").objectStore(storeName).getAll();
    request.onsuccess = () => resolve(request.result || []);
    request.onerror = () => reject(request.error);
  });
}

function bindEvents() {
  groupInput.addEventListener("change", populateStudentsByGroup);
  rosterViewGroup.addEventListener("change", renderStudentRoster);
  studentRosterForm.addEventListener("submit", onAddStudent);
  form.addEventListener("submit", onSaveRecord);
  clearFormButton.addEventListener("click", () => {
    editingRecordId = null; form.reset(); if (form.date) form.date.valueAsDate = new Date(); populateStudentsByGroup(); showStatus("Formulario limpio.");
  });
  searchInput.addEventListener("input", renderRecords);
  groupFilter.addEventListener("change", () => { populateStudentFilter(); renderRecords(); });
  studentFilter.addEventListener("change", renderRecords);
  monthFilter.addEventListener("change", renderRecords);
  exportCsvButton.addEventListener("click", exportCSV);
  exportWordButton.addEventListener("click", exportWord);
  exportJsonButton.addEventListener("click", exportJSON);
  importJsonInput.addEventListener("change", importJSON);
  generateReportButton.addEventListener("click", generateAutoReport);
}

async function onAddStudent(e) {
  e.preventDefault();
  const group = cleanText(rosterGroupInput.value), name = cleanText(rosterStudentNameInput.value);
  if (!group || !name) return showStatus("Completa grupo y nombre del alumno.", true);
  const id = `${group}::${name}`;
  if (students.some((s) => normalize(s.id) === normalize(id))) return showStatus("Ese alumno ya existe en ese grupo.", true);
  await saveStudent(buildStudent(group, name));
  students = await loadStudents();
  studentRosterForm.reset();
  render();
  showStatus("Alumno agregado correctamente.");
}

async function onSaveRecord(e) {
  e.preventDefault();
  const data = Object.fromEntries(new FormData(form).entries());
  if (!data.group || !data.studentName) return showStatus("Selecciona grupo y alumno.", true);
  const record = { id: editingRecordId || createId(), ...data, updatedAt: new Date().toISOString() };
  await saveRecord(record);
  records = await loadRecords();
  editingRecordId = null;
  form.reset(); if (form.date) form.date.valueAsDate = new Date(); populateStudentsByGroup(); render();
  showStatus("Registro guardado correctamente.");
}

function render() { renderStudentRoster(); populateStudentsByGroup(); populateStudentFilter(); populateReportStudentFilter(); renderSummary(); renderRecords(); }

function renderSummary() {
  totalCount.textContent = String(records.length);
  studentCount.textContent = String(new Set(records.map((r) => `${normalize(r.group)}::${normalize(r.studentName)}`)).size);
  const today = new Date().toISOString().slice(0, 10);
  todayCount.textContent = String(records.filter((r) => r.date === today).length);
}

function renderStudentRoster() {
  studentRosterList.innerHTML = "";
  const selectedGroup = rosterViewGroup.value;
  const visibleStudents = selectedGroup ? students.filter((s) => s.group === selectedGroup) : students;

  if (!visibleStudents.length) {
    studentRosterList.innerHTML = '<p class="empty-state">No hay alumnos para el grupo seleccionado.</p>';
    return;
  }

  visibleStudents.sort((a,b)=>a.name.localeCompare(b.name, "es")).forEach((s) => {
    const row = document.createElement("div"); row.className = "roster-row";
    const label = document.createElement("span"); label.textContent = `${s.group} — ${s.name}`;
    const removeBtn = document.createElement("button"); removeBtn.type = "button"; removeBtn.className = "icon-button delete-button"; removeBtn.textContent = "Quitar";
    removeBtn.addEventListener("click", async () => { await deleteStudentById(s.id); students = await loadStudents(); render(); showStatus("Alumno quitado."); });
    row.append(label, removeBtn); studentRosterList.appendChild(row);
  });
}

function populateStudentsByGroup() {
  const selectedGroup = groupInput.value;
  studentNameInput.innerHTML = "";
  const option = document.createElement("option"); option.value = ""; option.textContent = selectedGroup ? "Seleccionar alumno" : "Selecciona un grupo primero";
  studentNameInput.appendChild(option);
  if (!selectedGroup) return;
  students.filter((s) => s.group === selectedGroup).sort((a,b)=>a.name.localeCompare(b.name, "es")).forEach((s) => {
    const o = document.createElement("option"); o.value = s.name; o.textContent = s.name; studentNameInput.appendChild(o);
  });
}

function renderRecords() {
  recordList.innerHTML = "";
  const filtered = getFilteredRecords().sort((a,b)=> (a.date < b.date ? 1 : -1));
  if (!filtered.length) return void (recordList.innerHTML = '<p class="empty-state">No hay registros.</p>');
  filtered.forEach((r) => {
    const card = template.content.firstElementChild.cloneNode(true);
    card.querySelector("h3").textContent = r.studentName || "(Sin nombre)";
    card.querySelector(".record-meta").textContent = `${r.date || "Sin fecha"} · ${r.group || ""} · ${r.interventionType || ""}`;
    const detail = card.querySelector(".record-detail");
    addDetail(detail, "Área principal", r.area); addDetail(detail, "Objetivo", r.objective); addDetail(detail, "Actividad", r.activity); addDetail(detail, "Respuesta", r.response || "—"); addDetail(detail, "Seguimiento", r.followUp || "—");
    card.querySelector(".edit-button").addEventListener("click", () => startEdit(r.id));
    card.querySelector(".delete-button").addEventListener("click", async () => {
      if (!confirm(`¿Eliminar registro de "${r.studentName}"?`)) return; await deleteRecordById(r.id); records = await loadRecords(); render(); showStatus("Registro eliminado.");
    });
    recordList.appendChild(card);
  });
}

function addDetail(dl, title, value) {
  const wrap = document.createElement("div"); const dt = document.createElement("dt"); const dd = document.createElement("dd");
  dt.textContent = title; dd.textContent = value || "—"; wrap.append(dt, dd); dl.appendChild(wrap);
}

function getFilteredRecords() {
  const query = normalize(searchInput.value), selectedGroup = groupFilter.value, selectedStudent = studentFilter.value, selectedMonth = monthFilter.value;
  return records.filter((r) => (normalize(r.studentName).includes(query) || normalize(r.group).includes(query) || normalize(r.area).includes(query) || normalize(r.objective).includes(query)) &&
    (selectedGroup === "" || r.group === selectedGroup) &&
    (selectedStudent === "" || normalize(r.studentName) === normalize(selectedStudent)) &&
    (selectedMonth === "" || String(r.date || "").startsWith(selectedMonth)));
}

function populateStudentFilter() {
  const selectedGroup = groupFilter.value;
  const source = selectedGroup ? records.filter((r) => r.group === selectedGroup) : records;
  const uniqueNames = [...new Set(source.map((r) => cleanText(r.studentName)).filter(Boolean))].sort((a,b)=>a.localeCompare(b, "es"));
  const current = studentFilter.value;
  studentFilter.innerHTML = '<option value="">Todos los alumnos</option>';
  uniqueNames.forEach((name) => {
    const o = document.createElement("option"); o.value = name; o.textContent = name; studentFilter.appendChild(o);
  });
  if ([...studentFilter.options].some((o) => o.value === current)) studentFilter.value = current;
}


function populateReportStudentFilter() {
  const current = reportStudentFilter.value;
  const names = [...new Set(records.map((r) => cleanText(r.studentName)).filter(Boolean))].sort((a, b) => a.localeCompare(b, "es"));
  reportStudentFilter.innerHTML = '<option value="">Selecciona alumno</option>';
  names.forEach((name) => {
    const option = document.createElement("option");
    option.value = name;
    option.textContent = name;
    reportStudentFilter.appendChild(option);
  });
  if ([...reportStudentFilter.options].some((o) => o.value === current)) reportStudentFilter.value = current;
}

function generateAutoReport() {
  const student = reportStudentFilter.value;
  const month = reportMonthFilter.value;
  if (!student) return showStatus("Selecciona un alumno para generar el informe.", true);
  if (!month) return showStatus("Selecciona un mes para generar el informe.", true);

  const studentRecords = records
    .filter((r) => normalize(r.studentName) === normalize(student) && String(r.date || "").startsWith(month))
    .sort((a, b) => (a.date > b.date ? 1 : -1));

  if (!studentRecords.length) {
    autoReport.hidden = false;
    autoReportContent.textContent = `No hay registros para ${student} en ${month}.`;
    return showStatus("No hay datos suficientes para el informe.", true);
  }

  const countBy = (arr, key) => {
    const map = new Map();
    arr.forEach((item) => {
      const value = cleanText(item[key]) || "Sin dato";
      map.set(value, (map.get(value) || 0) + 1);
    });
    return [...map.entries()].sort((a, b) => b[1] - a[1]);
  };

  const topArea = countBy(studentRecords, "area")[0]?.[0] || "Sin dato";
  const topIntervention = countBy(studentRecords, "interventionType")[0]?.[0] || "Sin dato";
  const activities = [...new Set(studentRecords.map((r) => cleanText(r.activity)).filter(Boolean))].slice(0, 5);
  const responses = studentRecords.map((r) => cleanText(r.response)).filter(Boolean);
  const followUps = studentRecords.map((r) => cleanText(r.followUp)).filter(Boolean);

  const early = responses.slice(0, Math.ceil(responses.length / 2)).join(" ");
  const late = responses.slice(Math.ceil(responses.length / 2)).join(" ");

  const evolution = responses.length < 2
    ? "Con los registros disponibles aún se requiere más información para describir una evolución mensual con mayor precisión."
    : `Durante ${month}, se observa una transición desde: "${shorten(early)}" hacia: "${shorten(late)}", sugiriendo cambios graduales en la participación y respuesta.`;

  const report = `INFORME AUTOMÁTICO DE SEGUIMIENTO
Alumno: ${student}
Periodo: ${month}
Registros analizados: ${studentRecords.length}

1) Análisis cualitativo
Se observa un énfasis en el área de ${topArea} con predominio de intervenciones tipo ${topIntervention}. Esto sugiere la necesidad de sostener estrategias específicas y continuidad en la intervención.

2) Perfil del estudiante
El alumno ha participado principalmente en intervenciones de tipo ${topIntervention}, con trabajo focalizado en ${topArea}. Se identifican avances graduales vinculados a la estructura de las actividades propuestas.

3) Evolución del estudiante
${evolution}

4) Estrategias utilizadas
${activities.length ? activities.map((a, i) => `${i + 1}. ${a}`).join("\n") : "No se registraron estrategias en el periodo seleccionado."}

5) Respuestas observadas
${responses.length ? responses.map((r, i) => `${i + 1}. ${r}`).join("\n") : "No se registraron respuestas observadas en el periodo seleccionado."}

6) Seguimiento
${followUps.length ? followUps.map((f, i) => `${i + 1}. ${f}`).join("\n") : "No se registraron acuerdos o seguimiento en el periodo seleccionado."}
`;

  autoReport.hidden = false;
  autoReportContent.textContent = report;
  showStatus("Informe automático generado.");
}

function shorten(text, max = 170) {
  const clean = cleanText(text);
  return clean.length > max ? clean.slice(0, max - 1) + "…" : clean;
}

function startEdit(recordId) {
  const r = records.find((x) => x.id === recordId); if (!r) return;
  editingRecordId = r.id;
  form.date.value = r.date || ""; form.group.value = r.group || ""; populateStudentsByGroup(); form.studentName.value = r.studentName || "";
  form.interventionType.value = r.interventionType || ""; form.area.value = r.area || ""; form.objective.value = r.objective || ""; form.activity.value = r.activity || "";
  form.response.value = r.response || ""; form.followUp.value = r.followUp || "";
  window.scrollTo({ top: 0, behavior: "smooth" }); showStatus("Editando registro...");
}

function exportCSV() {
  const visibleRecords = getFilteredRecords().sort((a, b) => (a.date < b.date ? 1 : -1));
  if (!visibleRecords.length) return showStatus("No hay registros visibles para exportar.", true);

  const columns = [
    { key: "id", label: "ID" },
    { key: "date", label: "Fecha" },
    { key: "group", label: "Grupo escolar" },
    { key: "studentName", label: "Alumno" },
    { key: "interventionType", label: "Tipo de intervención" },
    { key: "area", label: "Área principal" },
    { key: "objective", label: "Objetivo" },
    { key: "activity", label: "Actividad" },
    { key: "response", label: "Respuesta" },
    { key: "followUp", label: "Seguimiento" },
    { key: "updatedAt", label: "Última actualización" }
  ];

  const escapeCsv = (value) => `"${String(value ?? "").replaceAll('"', '""')}"`;
  const lines = [columns.map((column) => escapeCsv(column.label)).join(",")];

  visibleRecords.forEach((record) => {
    lines.push(columns.map((column) => escapeCsv(record[column.key])).join(","));
  });

  downloadFile("registros_cam_filtrados.csv", "text/csv;charset=utf-8;", lines.join("\n"));
  showStatus(`CSV exportado con ${visibleRecords.length} registro(s) visibles.`);
}

function exportWord() {
  const visibleRecords = getFilteredRecords().sort((a, b) => (a.date < b.date ? 1 : -1));
  if (!visibleRecords.length) return showStatus("No hay registros visibles para exportar.", true);

  const htmlRows = visibleRecords.map((record) => `
    <tr>
      <td>${escapeHtml(record.date)}</td>
      <td>${escapeHtml(record.group)}</td>
      <td>${escapeHtml(record.studentName)}</td>
      <td>${escapeHtml(record.interventionType)}</td>
      <td>${escapeHtml(record.area)}</td>
      <td>${escapeHtml(record.objective)}</td>
      <td>${escapeHtml(record.activity)}</td>
      <td>${escapeHtml(record.response)}</td>
      <td>${escapeHtml(record.followUp)}</td>
    </tr>
  `).join("");

  const docHtml = `<!doctype html>
  <html><head><meta charset="utf-8"><title>Registros CAM</title>
  <style>
    body { font-family: Arial, sans-serif; font-size: 12px; }
    h1 { font-size: 18px; }
    table { border-collapse: collapse; width: 100%; }
    th, td { border: 1px solid #999; padding: 6px; vertical-align: top; }
    th { background: #f0f0f0; text-align: left; }
  </style>
  </head><body>
    <h1>Registros de intervenciones CAM</h1>
    <p>Total exportado: ${visibleRecords.length}</p>
    <table>
      <thead>
        <tr>
          <th>Fecha</th><th>Grupo escolar</th><th>Alumno</th><th>Tipo de intervención</th>
          <th>Área principal</th><th>Objetivo</th><th>Actividad</th><th>Respuesta</th><th>Seguimiento</th>
        </tr>
      </thead>
      <tbody>${htmlRows}</tbody>
    </table>
  </body></html>`;

  downloadFile("registros_cam_filtrados.doc", "application/msword;charset=utf-8;", docHtml);
  showStatus(`Word exportado con ${visibleRecords.length} registro(s) visibles.`);
}

function exportJSON() { downloadFile("respaldo_cam.json", "application/json;charset=utf-8;", JSON.stringify({ version:1, exportedAt:new Date().toISOString(), records, students }, null, 2)); showStatus("Respaldo exportado."); }
function importJSON(event) {
  const file = event.target.files?.[0]; if (!file) return;
  const reader = new FileReader();
  reader.onload = async () => {
    try {
      const data = JSON.parse(String(reader.result || "{}"));
      if (!Array.isArray(data.records) || !Array.isArray(data.students)) throw new Error("Formato inválido");
      const tx = db.transaction([RECORD_STORE_NAME, STUDENT_STORE_NAME], "readwrite");
      const recordStore = tx.objectStore(RECORD_STORE_NAME), studentStore = tx.objectStore(STUDENT_STORE_NAME);
      recordStore.clear(); studentStore.clear(); data.records.forEach((r) => recordStore.put(r)); data.students.forEach((s) => studentStore.put(s));
      await new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); });
      records = await loadRecords(); students = await loadStudents(); render(); showStatus("Respaldo importado correctamente.");
    } catch { showStatus("Error al importar respaldo.", true); }
    finally { importJsonInput.value = ""; }
  };
  reader.readAsText(file);
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll("\"", "&quot;")
    .replaceAll("'", "&#39;");
}

function normalize(value) { return cleanText(value).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, ""); }
function cleanText(value) { return String(value ?? "").trim(); }
function showStatus(message, isError = false) { statusMessage.textContent = message; statusMessage.style.color = isError ? "#b91c1c" : "#065f46"; setTimeout(() => { if (statusMessage.textContent === message) statusMessage.textContent = ""; }, 3500); }
function downloadFile(filename, mimeType, content) { const blob = new Blob([content], { type: mimeType }); const url = URL.createObjectURL(blob); const link = document.createElement("a"); link.href = url; link.download = filename; link.click(); URL.revokeObjectURL(url); }
