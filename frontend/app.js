const $ = (selector) => document.querySelector(selector);
const PAGE_SIZE = 15;
let page = 1;
let totalPages = 1;
let activeDevice = null;
let searchTimer;
const chartColors = ['#bd3854', '#262626', '#8a8a85', '#c8c1b8', '#6d8196', '#b57851'];

async function api(path, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (options.body && typeof options.body === 'string' && !headers['Content-Type']) headers['Content-Type'] = 'application/json';
  const response = await fetch(`/api${path}`, { ...options, headers });
  if (!response.ok) {
    const error = await response.json().catch(() => ({ detail: response.statusText }));
    throw new Error(error.detail || 'Request failed');
  }
  return response.json();
}
function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[ch]);
}
function toast(message) {
  const element = $('#toast');
  element.textContent = message;
  element.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => element.classList.remove('show'), 3200);
}
function statusClass(status) {
  const value = (status || '').toLowerCase();
  if (value.includes('use') || value === 'assigned') return 'st-use';
  if (value.includes('stock') || value === 'spare') return 'st-stock';
  if (value.includes('repair')) return 'st-repair';
  if (value.includes('retired')) return 'st-retired';
  return 'st-unknown';
}
function iconType(type) {
  return /phone/i.test(type) ? '▯' : /tablet/i.test(type) ? '▭' : /monitor/i.test(type) ? '▣' : '▱';
}
function showView(view) {
  document.querySelectorAll('.view').forEach((section) => section.classList.toggle('hidden', section.id !== `${view}-view`));
  document.querySelectorAll('.nav').forEach((button) => button.classList.toggle('active', button.dataset.view === view));
  $('#crumb-current').textContent = view === 'assistant' ? 'AI Assistant' : view[0].toUpperCase() + view.slice(1);
  if (view === 'inventory') loadInventory();
  if (view === 'assistant') loadSuggestions();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}
function setBackendStatus(online) {
  const dot = $('#backend-dot');
  dot.className = `live-dot ${online ? 'online' : 'offline'}`;
  $('#backend-status').textContent = online ? 'API connected' : 'API unavailable';
}
async function checkBackend() {
  try {
    await api('/health');
    setBackendStatus(true);
    $('#api-indicator').className = 'check-indicator online';
    $('#api-check-title').textContent = 'Backend is responding';
    $('#api-check-detail').textContent = 'The API is reachable. Inventory actions are ready.';
    return true;
  } catch {
    setBackendStatus(false);
    $('#api-indicator').className = 'check-indicator offline';
    $('#api-check-title').textContent = 'Backend is not responding';
    $('#api-check-detail').textContent = 'Start the backend in Terminal 1, then choose “Check again”.';
    return false;
  }
}

async function loadOverview() {
  try {
    const [summary, suggestions] = await Promise.all([api('/summary'), api('/suggestions?state=pending')]);
    $('#today-label').textContent = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }).format(new Date()).toUpperCase();
    $('#total-stat').textContent = summary.total.toLocaleString();
    $('#attention-stat').textContent = summary.needs_review.toLocaleString();
    $('#countries-stat').textContent = summary.countries.length.toLocaleString();
    $('#nav-count').textContent = summary.total.toLocaleString();
    $('#review-count').textContent = suggestions.total.toLocaleString();
    const inUse = summary.statuses.find((item) => item.label.toLowerCase() === 'in use')?.count || 0;
    $('#inuse-stat').textContent = inUse.toLocaleString();
    $('#donut-total').textContent = summary.total.toLocaleString();
    const statusTotal = summary.statuses.reduce((total, item) => total + item.count, 0) || 1;
    let cursor = 0;
    const segments = summary.statuses.map((item, index) => {
      const end = cursor + item.count / statusTotal * 100;
      const segment = `${chartColors[index % chartColors.length]} ${cursor}% ${end}%`;
      cursor = end;
      return segment;
    });
    $('#donut').style.background = `conic-gradient(${segments.join(',')})`;
    $('#status-legend').innerHTML = summary.statuses.slice(0, 5).map((item, index) => `<div class="legend-row"><i style="background:${chartColors[index % chartColors.length]}"></i>${escapeHtml(item.label)}<b>${item.count}</b></div>`).join('');
    const countries = summary.countries.slice(0, 8);
    const largestCountry = countries[0]?.count || 1;
    $('#country-list').innerHTML = countries.map((item) => `<div class="country-row"><div><span>${escapeHtml(item.label)}</span><b>${item.count}</b></div><div class="bar"><i style="width:${Math.round(item.count / largestCountry * 100)}%"></i></div></div>`).join('');
    const devices = await api('/devices?page=1&page_size=5&sort=asset_tag&order=desc');
    $('#recent-rows').innerHTML = devices.items.length ? devices.items.map((device) => `<tr><td><div class="device-cell"><span class="device-icon">${iconType(device.device_type)}</span><span>${escapeHtml(device.model)}<small>${escapeHtml(device.asset_tag)} · ${escapeHtml(device.manufacturer)}</small></span></div></td><td><span class="status-badge ${statusClass(device.status)}">${escapeHtml(device.status || 'Unknown')}</span></td><td>${escapeHtml(device.assigned_to || '—')}</td><td>${escapeHtml(device.country || '—')}</td></tr>`).join('') : '<tr><td colspan="4" class="empty-state">No devices yet. Add a device or import a CSV.</td></tr>';
    $('#refreshed-at').textContent = `Updated ${new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
    setBackendStatus(true);
  } catch (error) {
    setBackendStatus(false);
    toast(`Could not load the dashboard: ${error.message}`);
  }
}
async function fillFilters() {
  const filters = await api('/filters');
  for (const [id, key, label] of [['country-filter', 'country', 'All locations'], ['status-filter', 'status', 'All statuses'], ['type-filter', 'device_type', 'All types']]) {
    const select = $(`#${id}`);
    const selected = select.value;
    select.innerHTML = `<option value="">${label}</option>` + filters[key].map((value) => `<option value="${escapeHtml(value)}">${escapeHtml(value)}</option>`).join('');
    select.value = selected;
    select.dataset.ready = '1';
  }
}
async function loadInventory() {
  try {
    if (!$('#country-filter').dataset.ready) await fillFilters();
    const params = new URLSearchParams({ page, page_size: PAGE_SIZE, q: $('#search').value, country: $('#country-filter').value, status: $('#status-filter').value, device_type: $('#type-filter').value });
    const result = await api(`/devices?${params}`);
    totalPages = Math.max(result.pages, 1);
    $('#page-info').textContent = `Showing ${result.total ? (page - 1) * PAGE_SIZE + 1 : 0}–${Math.min(page * PAGE_SIZE, result.total)} of ${result.total}`;
    $('#prev').disabled = page <= 1;
    $('#next').disabled = page >= totalPages;
    $('#device-rows').innerHTML = result.items.length ? result.items.map((device) => `<tr><td><div class="device-cell"><span class="device-icon">${iconType(device.device_type)}</span><span>${escapeHtml(device.asset_tag)}<small>${escapeHtml(device.manufacturer || '')}</small></span></div></td><td>${escapeHtml(device.device_type || '—')}<small class="model-subtitle">${escapeHtml(device.model || '')}</small></td><td>${escapeHtml(device.serial_number || '') || '<span class="missing-value">Missing</span>'}</td><td><span class="status-badge ${statusClass(device.status)}">${escapeHtml(device.status || 'Unknown')}</span></td><td>${escapeHtml(device.assigned_to || '—')}</td><td>${escapeHtml(device.country || '—')}</td><td><button class="row-menu" type="button" data-edit-tag="${escapeHtml(device.asset_tag)}" aria-label="Edit ${escapeHtml(device.asset_tag)}">···</button></td></tr>`).join('') : '<tr><td colspan="7" class="empty-state">No devices match these filters.</td></tr>';
  } catch (error) {
    toast(`Could not load inventory: ${error.message}`);
  }
}
async function editDevice(assetTag) {
  try {
    activeDevice = await api(`/devices/${encodeURIComponent(assetTag)}`);
    const fields = ['serial_number', 'device_type', 'manufacturer', 'model', 'status', 'assigned_to', 'country', 'purchase_date', 'warranty_end', 'cost'];
    $('#edit-fields').innerHTML = fields.map((field) => `<div class="form-field"><label for="edit-${field}">${field.replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase())}</label><input id="edit-${field}" name="${field}" value="${escapeHtml(activeDevice[field] ?? '')}" ${field.includes('date') ? 'type="date"' : ''} ${field === 'cost' ? 'type="number" min="0" step="0.01"' : ''}></div>`).join('');
    $('#edit-dialog').showModal();
  } catch (error) { toast(error.message); }
}
async function saveEditedDevice(event) {
  event.preventDefault();
  const body = Object.fromEntries(new FormData(event.currentTarget));
  body.cost = body.cost === '' ? null : Number(body.cost);
  try {
    await api(`/devices/${encodeURIComponent(activeDevice.asset_tag)}`, { method: 'PUT', body: JSON.stringify(body) });
    $('#edit-dialog').close();
    toast('Device record updated');
    invalidateFilters();
    await Promise.all([loadInventory(), loadOverview()]);
  } catch (error) { toast(error.message); }
}
function invalidateFilters() { $('#country-filter').dataset.ready = ''; }
function openAddDevice() {
  $('#add-form').reset();
  $('#add-dialog').showModal();
}
async function createDevice(event) {
  event.preventDefault();
  const body = Object.fromEntries(new FormData(event.currentTarget));
  body.serial_number ||= null;
  body.assigned_to ||= null;
  body.purchase_date ||= null;
  body.warranty_end ||= null;
  body.cost = body.cost === '' ? null : Number(body.cost);
  try {
    await api('/devices', { method: 'POST', body: JSON.stringify(body) });
    $('#add-dialog').close();
    toast('Device added to inventory');
    page = 1;
    invalidateFilters();
    await Promise.all([loadInventory(), loadOverview()]);
  } catch (error) { toast(error.message); }
}
function openImportDialog() { $('#import-dialog').showModal(); }
async function importCsv(event) {
  const input = event.currentTarget;
  const file = input.files?.[0];
  if (!file) return;
  try {
    const result = await api('/devices/import', { method: 'POST', headers: { 'Content-Type': 'text/csv; charset=utf-8' }, body: await file.text() });
    $('#import-dialog').close();
    input.value = '';
    toast(`Imported ${result.imported} rows; skipped ${result.skipped} duplicate asset tags`);
    page = 1;
    invalidateFilters();
    await Promise.all([loadInventory(), loadOverview()]);
  } catch (error) {
    input.value = '';
    toast(`CSV import failed: ${error.message}`);
  }
}
async function loadSuggestions() {
  const state = $('#suggestion-state').value;
  try {
    const [suggestions, issues, pending] = await Promise.all([api(`/suggestions?state=${state}`), api('/issues'), api('/suggestions?state=pending')]);
    $('#suggestion-total').textContent = suggestions.total;
    $('#review-count').textContent = pending.total;
    $('#suggestions').innerHTML = suggestions.items.length ? suggestions.items.map((item) => `<article class="suggestion-card"><div class="suggestion-asset">${escapeHtml(item.asset_tag)}<small>${escapeHtml(item.field.replaceAll('_', ' '))} · ${escapeHtml(item.state)}</small></div><div><div class="field-label">SUGGESTED CHANGE</div><div class="change-values"><span class="old-value">${escapeHtml(item.old_value || 'Empty')}</span><span>→</span> <span class="new-value">${escapeHtml(item.suggested_value)}</span></div><div class="reason">${escapeHtml(item.reason)}</div></div><div class="confidence">CONFIDENCE<b>${Math.round(item.confidence * 100)}%</b></div>${state === 'pending' ? `<div class="suggest-actions"><button class="reject" data-decision="reject" data-suggestion-id="${item.id}">Reject</button><button class="approve" data-decision="approve" data-suggestion-id="${item.id}">Approve</button></div>` : `<span class="status-badge ${state === 'approved' ? 'st-use' : 'st-retired'}">${state}</span>`}</article>`).join('') : `<div class="panel empty-state"><strong>All clear for now</strong>No ${escapeHtml(state)} suggestions. Click “Find issues” to scan the inventory.</div>`;
    const pendingKeys = new Set(pending.items.map((item) => `${item.asset_tag}|${item.field}`));
    const unresolved = issues.items.filter((item) => !pendingKeys.has(`${item.asset_tag}|${item.field}`));
    $('#issue-rows').innerHTML = unresolved.length ? unresolved.slice(0, 30).map((item) => `<tr><td>${escapeHtml(item.asset_tag)}</td><td>${escapeHtml(item.field.replaceAll('_', ' '))}</td><td>${escapeHtml(item.value || 'Empty')}</td><td>${escapeHtml(item.reason)}</td></tr>`).join('') : '<tr><td colspan="4" class="empty-state">No unresolved manual issues.</td></tr>';
  } catch (error) { toast(`Could not load suggestions: ${error.message}`); }
}
async function decideSuggestion(id, decision) {
  try {
    await api(`/suggestions/${id}/decision`, { method: 'POST', body: JSON.stringify({ decision }) });
    toast(decision === 'approve' ? 'Suggestion approved and applied' : 'Suggestion rejected');
    await Promise.all([loadSuggestions(), loadOverview()]);
  } catch (error) { toast(error.message); }
}
async function generateSuggestions() {
  const button = $('#generate');
  button.disabled = true;
  button.textContent = 'Scanning…';
  try {
    const result = await api('/suggestions/generate', { method: 'POST' });
    $('.mock-chip').textContent = `${result.mode.toUpperCase()} MODE`;
    toast(`${result.created} new suggestions created`);
    await Promise.all([loadSuggestions(), loadOverview()]);
  } catch (error) { toast(error.message); }
  finally { button.disabled = false; button.innerHTML = '✳ &nbsp;Find issues'; }
}
function setTemplateDownload() {
  const header = 'asset_tag,serial_number,device_type,manufacturer,model,status,assigned_to,country,purchase_date,warranty_end,cost';
  $('#download-template').href = `data:text/csv;charset=utf-8,${encodeURIComponent(`${header}\n`)}`;
}

// Navigation and header actions
$('.brand').addEventListener('click', (event) => { event.preventDefault(); showView('overview'); });
document.querySelectorAll('.nav').forEach((button) => button.addEventListener('click', () => showView(button.dataset.view)));
document.querySelectorAll('[data-view-link]').forEach((button) => button.addEventListener('click', () => showView(button.dataset.viewLink)));
document.querySelectorAll('[data-action="add-device"]').forEach((button) => button.addEventListener('click', openAddDevice));
$('#global-search').addEventListener('click', () => { showView('inventory'); setTimeout(() => $('#search').focus(), 0); });
$('#open-assistant').addEventListener('click', () => showView('assistant'));

// Inventory controls
$('#search').addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = setTimeout(() => { page = 1; loadInventory(); }, 220); });
['country-filter', 'status-filter', 'type-filter'].forEach((id) => $(`#${id}`).addEventListener('change', () => { page = 1; loadInventory(); }));
$('#refresh').addEventListener('click', () => { loadInventory(); loadOverview(); });
$('#prev').addEventListener('click', () => { page = Math.max(1, page - 1); loadInventory(); });
$('#next').addEventListener('click', () => { page = Math.min(totalPages, page + 1); loadInventory(); });
$('#device-rows').addEventListener('click', (event) => { const button = event.target.closest('[data-edit-tag]'); if (button) editDevice(button.dataset.editTag); });
$('#edit-form').addEventListener('submit', saveEditedDevice);

// Add and import flows
$('#add-form').addEventListener('submit', createDevice);
$('#add-close').addEventListener('click', () => $('#add-dialog').close());
$('#add-cancel').addEventListener('click', () => $('#add-dialog').close());
$('#import-csv').addEventListener('click', openImportDialog);
$('#import-close').addEventListener('click', () => $('#import-dialog').close());
$('#choose-csv').addEventListener('click', () => $('#csv-file').click());
$('#csv-file').addEventListener('change', importCsv);
setTemplateDownload();

// AI review controls
$('#generate').addEventListener('click', generateSuggestions);
$('#suggestion-state').addEventListener('change', loadSuggestions);
$('#suggestions').addEventListener('click', (event) => {
  const button = event.target.closest('[data-decision]');
  if (button) decideSuggestion(button.dataset.suggestionId, button.dataset.decision);
});

// Help panel and service status
const helpDialog = $('#help-dialog');
$('#help-open').addEventListener('click', async () => { helpDialog.showModal(); await checkBackend(); });
$('#help-close').addEventListener('click', () => helpDialog.close());
$('#api-retry').addEventListener('click', checkBackend);
document.querySelectorAll('[data-help-view]').forEach((button) => button.addEventListener('click', () => { helpDialog.close(); showView(button.dataset.helpView); }));

checkBackend();
loadOverview();
