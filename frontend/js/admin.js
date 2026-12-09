/**
 * ==========================================================================
 * CampusNotice - Centralized College Announcements Portal
 * admin.js: Administrator Announcement Management Controller
 * ==========================================================================
 *
 * MENTOR NOTES FOR STUDENT PRESENTATION:
 * - Route Protection: Immediately checks AuthStorage on load. If unauthenticated,
 *   redirects the browser to admin-login.html.
 * - Single Source of Truth: We never mutate frontend UI state in isolation.
 *   Every create, edit, pin, and delete operation triggers an API write followed
 *   by fresh database synchronization.
 * - Security: Bearer token is automatically attached by api.js to write requests.
 *   If the token expires (HTTP 401), session is cleared and user is redirected.
 */

import { api } from './api.js';
import { formatDate, getDeadlineStatus, createElement, AuthStorage } from './utils.js';

// DOM Element References
const elements = {
  logoutBtn: document.getElementById('admin-logout-btn'),
  openCreateModalBtn: document.getElementById('open-create-modal-btn'),
  emptyCreateBtn: document.getElementById('empty-create-btn'),
  refreshBtn: document.getElementById('admin-refresh-btn'),
  alertBanner: document.getElementById('admin-alert'),
  emailStatusBar: document.getElementById('email-status-bar'),
  emailStatusIcon: document.getElementById('email-status-icon'),
  emailStatusText: document.getElementById('email-status-text'),
  emailStatusClose: document.getElementById('email-status-close'),

  // Filters
  searchInput: document.getElementById('admin-search-input'),
  categoryFilter: document.getElementById('admin-category-filter'),

  // Table & States
  loadingState: document.getElementById('admin-loading'),
  emptyState: document.getElementById('admin-empty'),
  tableWrapper: document.getElementById('admin-table-wrapper'),
  tableBody: document.getElementById('admin-table-body'),

  // Form Modal Elements
  formModal: document.getElementById('announcement-modal'),
  formModalTitle: document.getElementById('form-modal-title'),
  announcementForm: document.getElementById('announcement-form'),
  formId: document.getElementById('form-announcement-id'),
  formTitle: document.getElementById('form-title'),
  formCategory: document.getElementById('form-category'),
  formDescription: document.getElementById('form-description'),
  formPublishedAt: document.getElementById('form-published-at'),
  formDeadline: document.getElementById('form-deadline'),
  formFileInput: document.getElementById('form-file-input'),
  filesCountBadge: document.getElementById('files-count-badge'),
  uploadFilesList: document.getElementById('upload-files-list'),
  addLinkBtn: document.getElementById('add-link-btn'),
  linksListContainer: document.getElementById('links-list-container'),
  formPinned: document.getElementById('form-pinned'),
  formSendEmail: document.getElementById('form-send-email'),
  emailOptionsContainer: document.getElementById('email-options-container'),
  formEmailRecipients: document.getElementById('form-email-recipients'),
  emailRecipientsError: document.getElementById('email-recipients-error'),
  recentRecipientsWrap: document.getElementById('recent-recipients-wrap'),
  recentRecipientsChips: document.getElementById('recent-recipients-chips'),
  addAllRecentBtn: document.getElementById('add-all-recent-btn'),
  titleError: document.getElementById('title-error'),
  descError: document.getElementById('desc-error'),
  saveBtn: document.getElementById('save-announcement-btn'),
  closeFormModalBtn: document.getElementById('close-form-modal-btn'),
  cancelFormBtn: document.getElementById('cancel-form-btn'),

  // Recently Sent Emails Section
  recentEmailsCount: document.getElementById('recent-emails-count'),
  refreshEmailsBtn: document.getElementById('refresh-emails-btn'),
  recentEmailsEmpty: document.getElementById('recent-emails-empty'),
  recentEmailsTableWrap: document.getElementById('recent-emails-table-wrap'),
  recentEmailsTbody: document.getElementById('recent-emails-tbody'),

  // Quick Send Email Modal Elements
  quickEmailModal: document.getElementById('quick-email-modal'),
  quickEmailForm: document.getElementById('quick-email-form'),
  quickEmailNoticeTitle: document.getElementById('quick-email-notice-title'),
  quickEmailRecipients: document.getElementById('quick-email-recipients'),
  quickEmailError: document.getElementById('quick-email-error'),
  quickRecentRecipientsWrap: document.getElementById('quick-recent-recipients-wrap'),
  quickRecentRecipientsChips: document.getElementById('quick-recent-recipients-chips'),
  quickAddAllRecentBtn: document.getElementById('quick-add-all-recent-btn'),
  submitQuickEmailBtn: document.getElementById('submit-quick-email-btn'),
  cancelQuickEmailBtn: document.getElementById('cancel-quick-email-btn'),
  closeQuickEmailBtn: document.getElementById('close-quick-email-btn'),

  // Delete Confirmation Modal Elements
  deleteModal: document.getElementById('delete-modal'),
  deleteNoticeTitle: document.getElementById('delete-notice-title'),
  confirmDeleteBtn: document.getElementById('confirm-delete-btn'),
  cancelDeleteBtn: document.getElementById('cancel-delete-btn'),
  closeDeleteModalBtn: document.getElementById('close-delete-modal-btn'),
};

// Component State
let announcementsCache = [];
let itemToDelete = null;
let quickEmailTargetItem = null;
let recentRecipientsCache = [];
let emailLogsCache = [];
let emailStatusSeq = 0;
let emailStatusHideTimer = null;
let selectedNewFiles = []; // Array of local File objects
let persistedFiles = [];   // Array of { url, name, isImage, size }
let linksList = [];        // Array of { label, url }

/**
 * Initializes Admin Dashboard
 */
function initAdmin() {
  // 1. Guard route: redirect if not logged in
  if (!AuthStorage.isAuthenticated()) {
    window.location.replace('admin-login.html');
    return;
  }

  // 2. Wire event listeners
  elements.logoutBtn.addEventListener('click', handleLogout);
  elements.openCreateModalBtn.addEventListener('click', openCreateModal);
  if (elements.emptyCreateBtn) {
    elements.emptyCreateBtn.addEventListener('click', openCreateModal);
  }
  elements.refreshBtn.addEventListener('click', loadAdminAnnouncements);

  // Search & Category Filter
  elements.searchInput.addEventListener('input', filterAndRenderTable);
  elements.categoryFilter.addEventListener('change', filterAndRenderTable);

  // Multiple Files & Links Listeners
  if (elements.formFileInput) {
    elements.formFileInput.addEventListener('change', handleFilesSelected);
  }
  if (elements.addLinkBtn) {
    elements.addLinkBtn.addEventListener('click', handleAddLinkRow);
  }

  // Form Modal Listeners
  elements.announcementForm.addEventListener('submit', handleFormSubmit);
  elements.closeFormModalBtn.addEventListener('click', closeFormModal);
  elements.cancelFormBtn.addEventListener('click', closeFormModal);

  // Email Option Listeners (Create/Edit Modal)
  if (elements.formSendEmail) {
    elements.formSendEmail.addEventListener('change', () => {
      toggleEmailOptions(elements.formSendEmail.checked);
    });
  }
  if (elements.formEmailRecipients) {
    elements.formEmailRecipients.addEventListener('input', () => {
      renderRecentChips({
        wrapEl: elements.recentRecipientsWrap,
        chipsEl: elements.recentRecipientsChips,
        inputEl: elements.formEmailRecipients,
      });
    });
  }
  if (elements.addAllRecentBtn) {
    elements.addAllRecentBtn.addEventListener('click', () => {
      addAllRecentToInput(elements.formEmailRecipients);
      renderRecentChips({
        wrapEl: elements.recentRecipientsWrap,
        chipsEl: elements.recentRecipientsChips,
        inputEl: elements.formEmailRecipients,
      });
    });
  }

  // Quick Send Email Modal Listeners
  if (elements.quickEmailForm) {
    elements.quickEmailForm.addEventListener('submit', handleQuickEmailSubmit);
    elements.closeQuickEmailBtn.addEventListener('click', closeQuickEmailModal);
    elements.cancelQuickEmailBtn.addEventListener('click', closeQuickEmailModal);
    elements.quickEmailRecipients.addEventListener('input', () => {
      renderRecentChips({
        wrapEl: elements.quickRecentRecipientsWrap,
        chipsEl: elements.quickRecentRecipientsChips,
        inputEl: elements.quickEmailRecipients,
      });
    });
    elements.quickAddAllRecentBtn.addEventListener('click', () => {
      addAllRecentToInput(elements.quickEmailRecipients);
      renderRecentChips({
        wrapEl: elements.quickRecentRecipientsWrap,
        chipsEl: elements.quickRecentRecipientsChips,
        inputEl: elements.quickEmailRecipients,
      });
    });
    elements.quickEmailModal.addEventListener('click', (e) => {
      if (e.target === elements.quickEmailModal) closeQuickEmailModal();
    });
  }

  if (elements.refreshEmailsBtn) {
    elements.refreshEmailsBtn.addEventListener('click', loadRecentEmails);
  }
  if (elements.emailStatusClose) {
    elements.emailStatusClose.addEventListener('click', hideEmailStatusBar);
  }

  // Delete Modal Listeners
  elements.confirmDeleteBtn.addEventListener('click', handleConfirmDelete);
  elements.closeDeleteModalBtn.addEventListener('click', closeDeleteModal);
  elements.cancelDeleteBtn.addEventListener('click', closeDeleteModal);

  // Backdrop dismissal
  elements.formModal.addEventListener('click', (e) => {
    if (e.target === elements.formModal) closeFormModal();
  });
  elements.deleteModal.addEventListener('click', (e) => {
    if (e.target === elements.deleteModal) closeDeleteModal();
  });

  // ESC key dismissal
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (elements.formModal.classList.contains('active')) closeFormModal();
      if (elements.quickEmailModal && elements.quickEmailModal.classList.contains('active')) closeQuickEmailModal();
      if (elements.deleteModal.classList.contains('active')) closeDeleteModal();
    }
  });

  // 3. Initial load from database
  loadAdminAnnouncements();
  loadRecentEmails();
}

/**
 * Handles administrator sign-out
 */
function handleLogout() {
  AuthStorage.clear();
  window.location.replace('admin-login.html');
}

/**
 * Fetches announcements from backend database
 */
async function loadAdminAnnouncements() {
  showLoading();

  try {
    const response = await api.getAnnouncements({ limit: 100 });
    announcementsCache = response.data || [];
    filterAndRenderTable();
  } catch (err) {
    console.error('[Admin Load Error]', err);
    if (err.status === 401) {
      handleAuthExpired();
      return;
    }
    showAlert(`Error connecting to backend database: ${err.message}`, 'error');
    showEmpty();
  }
}

/**
 * Filters cached announcements by search input & category and updates table
 */
function filterAndRenderTable() {
  const searchTerm = elements.searchInput.value.toLowerCase().trim();
  const selectedCat = elements.categoryFilter.value;

  const filtered = announcementsCache.filter((item) => {
    // Category check
    if (selectedCat !== 'All') {
      if ((item.category || '').toLowerCase() !== selectedCat.toLowerCase()) {
        return false;
      }
    }
    // Search check
    if (searchTerm) {
      const title = (item.title || '').toLowerCase();
      const desc = (item.description || '').toLowerCase();
      if (!title.includes(searchTerm) && !desc.includes(searchTerm)) {
        return false;
      }
    }
    return true;
  });

  // Sort: pinned first, then newest
  filtered.sort((a, b) => {
    if (a.pinned && !b.pinned) return -1;
    if (!a.pinned && b.pinned) return 1;
    return new Date(b.publishedAt || b.createdAt || 0) - new Date(a.publishedAt || a.createdAt || 0);
  });

  renderTableRows(filtered);
}

/**
 * Generates table rows with document.createElement()
 */
function renderTableRows(items) {
  elements.tableBody.innerHTML = '';

  if (items.length === 0) {
    showEmpty();
    return;
  }

  hideAllStates();
  elements.tableWrapper.style.display = 'block';

  items.forEach((item) => {
    const id = item._id || item.id;
    const tr = createElement('tr');
    tr.style.borderBottom = '1px solid var(--color-border)';

    // Column 1: Pinned / Status Toggle
    const tdPin = createElement('td');
    tdPin.style.padding = 'var(--space-3) var(--space-4)';
    const pinBtn = createElement('button', ['btn', 'btn-sm', item.pinned ? 'btn-primary' : 'btn-secondary']);
    pinBtn.type = 'button';
    pinBtn.title = item.pinned ? 'Click to unpin' : 'Click to pin to top';
    pinBtn.innerHTML = item.pinned ? '&#9733; Pinned' : '&#9734; Unpinned';
    pinBtn.addEventListener('click', () => handleTogglePin(item));
    tdPin.appendChild(pinBtn);
    tr.appendChild(tdPin);

    // Column 2: Title
    const tdTitle = createElement('td');
    tdTitle.style.padding = 'var(--space-3) var(--space-4)';
    const titleLink = createElement('a', [], item.title || 'Untitled');
    titleLink.href = `announcement.html?id=${encodeURIComponent(id)}`;
    titleLink.target = '_blank';
    titleLink.style.fontWeight = '600';
    titleLink.style.color = 'var(--color-text-main)';
    tdTitle.appendChild(titleLink);
    tr.appendChild(tdTitle);

    // Column 3: Category
    const tdCat = createElement('td');
    tdCat.style.padding = 'var(--space-3) var(--space-4)';
    const category = item.category || 'General';
    const catBadge = createElement('span', ['badge', `badge-${category.toLowerCase()}`], category);
    tdCat.appendChild(catBadge);
    tr.appendChild(tdCat);

    // Column 4: Published Date
    const tdDate = createElement('td');
    tdDate.style.padding = 'var(--space-3) var(--space-4)';
    tdDate.textContent = formatDate(item.publishedAt || item.createdAt);
    tdDate.style.color = 'var(--color-text-muted)';
    tr.appendChild(tdDate);

    // Column 5: Deadline Status
    const tdDeadline = createElement('td');
    tdDeadline.style.padding = 'var(--space-3) var(--space-4)';
    const deadlineInfo = getDeadlineStatus(item.deadline);
    if (deadlineInfo) {
      const deadlineSpan = createElement('span', ['deadline-indicator', deadlineInfo.status], deadlineInfo.formatted);
      deadlineSpan.style.margin = '0';
      deadlineSpan.style.padding = '2px 6px';
      tdDeadline.appendChild(deadlineSpan);
    } else {
      tdDeadline.textContent = 'None';
      tdDeadline.style.color = 'var(--color-text-subtle)';
    }
    tr.appendChild(tdDeadline);

    // Column 6: Actions (Edit & Delete)
    const tdActions = createElement('td');
    tdActions.style.padding = 'var(--space-3) var(--space-4)';
    tdActions.style.textAlign = 'right';

    const actionGroup = createElement('div');
    actionGroup.style.display = 'inline-flex';
    actionGroup.style.gap = 'var(--space-2)';

    // Mail Button
    const mailBtn = createElement('button', ['btn', 'btn-secondary', 'btn-sm'], 'Mail');
    mailBtn.type = 'button';
    mailBtn.title = 'Send this announcement via email';
    mailBtn.addEventListener('click', () => openQuickEmailModal(item));
    actionGroup.appendChild(mailBtn);

    // Edit Button
    const editBtn = createElement('button', ['btn', 'btn-secondary', 'btn-sm'], 'Edit');
    editBtn.type = 'button';
    editBtn.addEventListener('click', () => openEditModal(item));
    actionGroup.appendChild(editBtn);

    // Delete Button
    const deleteBtn = createElement('button', ['btn', 'btn-danger', 'btn-sm'], 'Delete');
    deleteBtn.type = 'button';
    deleteBtn.addEventListener('click', () => openDeleteModal(item));
    actionGroup.appendChild(deleteBtn);

    tdActions.appendChild(actionGroup);
    tr.appendChild(tdActions);

    elements.tableBody.appendChild(tr);
  });
}

/**
 * Toggles pinned status via backend PUT request
 */
async function handleTogglePin(item) {
  const id = item._id || item.id;
  const newPinnedState = !item.pinned;

  try {
    await api.updateAnnouncement(id, { pinned: newPinnedState });
    showAlert(`Notice "${item.title}" ${newPinnedState ? 'pinned to top' : 'unpinned'}.`, 'success');
    await loadAdminAnnouncements();
  } catch (err) {
    if (err.status === 401) return handleAuthExpired();
    showAlert(`Failed to update pinned state: ${err.message}`, 'error');
  }
}

/**
 * Handles multiple file selection from local device (PDF or Images only)
 */
function handleFilesSelected() {
  const fileInput = elements.formFileInput;
  if (!fileInput || !fileInput.files || fileInput.files.length === 0) return;

  const filesArray = Array.from(fileInput.files);
  const allowed = /\.(pdf|jpe?g|png|gif|webp|svg)$/i;

  let addedCount = 0;
  for (const f of filesArray) {
    if (allowed.test(f.name)) {
      selectedNewFiles.push(f);
      addedCount++;
    } else {
      showAlert(`File "${f.name}" was skipped: only PDF and images are allowed.`, 'error');
    }
  }

  // Reset file input so user can choose more files if desired
  fileInput.value = '';

  renderFilesList();
  if (addedCount > 0) {
    showAlert(`Added ${addedCount} file(s). They will be uploaded when saving.`, 'success');
  }
}

/**
 * Renders list of uploaded & staged files in Admin modal
 */
function renderFilesList() {
  if (!elements.uploadFilesList) return;
  elements.uploadFilesList.innerHTML = '';
  const totalCount = persistedFiles.length + selectedNewFiles.length;

  if (elements.filesCountBadge) {
    if (totalCount > 0) {
      elements.filesCountBadge.textContent = `${totalCount} file${totalCount > 1 ? 's' : ''}`;
      elements.filesCountBadge.style.display = 'inline-block';
    } else {
      elements.filesCountBadge.style.display = 'none';
    }
  }

  // 1. Render previously persisted files (from DB)
  persistedFiles.forEach((fileItem, idx) => {
    const rawName = fileItem.name || (fileItem.url ? fileItem.url.split('/').pop().split('?')[0] : 'Document');
    const isImage = Boolean(fileItem.isImage || (fileItem.url && /\.(jpe?g|png|gif|webp|svg)($|\?)/i.test(fileItem.url)));
    const row = createFileCardRow({
      name: rawName,
      sizeText: fileItem.size ? `${Math.round(fileItem.size / 1024)} KB` : '',
      isImage,
      previewUrl: fileItem.url,
      badgeText: 'Saved File',
      badgeColor: '#16a34a',
      onRemove: () => {
        persistedFiles.splice(idx, 1);
        renderFilesList();
      },
    });
    elements.uploadFilesList.appendChild(row);
  });

  // 2. Render newly selected local files
  selectedNewFiles.forEach((file, idx) => {
    const isImage = file.type.startsWith('image/');
    const previewUrl = isImage ? URL.createObjectURL(file) : null;
    const row = createFileCardRow({
      name: file.name,
      sizeText: `${Math.round(file.size / 1024)} KB`,
      isImage,
      previewUrl,
      badgeText: 'Ready to upload',
      badgeColor: 'var(--color-primary, #2563eb)',
      onRemove: () => {
        selectedNewFiles.splice(idx, 1);
        renderFilesList();
      },
    });
    elements.uploadFilesList.appendChild(row);
  });
}

/**
 * Creates a visual card item for a file in the modal list
 */
function createFileCardRow({ name, sizeText, isImage, previewUrl, badgeText, badgeColor, onRemove }) {
  const row = createElement('div');
  row.style.cssText = 'display: flex; align-items: center; gap: 12px; padding: 8px 12px; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 8px; box-shadow: 0 1px 2px rgba(0,0,0,0.03);';

  // Preview thumbnail or PDF icon
  if (isImage && previewUrl) {
    const img = createElement('img');
    img.src = previewUrl;
    img.alt = name;
    img.style.cssText = 'width: 44px; height: 44px; object-fit: cover; border-radius: 6px; border: 1px solid #e2e8f0; flex-shrink: 0;';
    row.appendChild(img);
  } else {
    const pdfIcon = createElement('div', [], 'PDF');
    pdfIcon.style.cssText = 'width: 44px; height: 44px; background: #fee2e2; color: #dc2626; border-radius: 6px; font-size: 13px; font-weight: bold; display: flex; align-items: center; justify-content: center; flex-shrink: 0; border: 1px solid #fecaca;';
    row.appendChild(pdfIcon);
  }

  // File information
  const infoCol = createElement('div');
  infoCol.style.cssText = 'flex: 1; min-width: 0;';
  const nameEl = createElement('div', [], name);
  nameEl.style.cssText = 'font-size: 13px; font-weight: 600; color: var(--color-text-main); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;';
  infoCol.appendChild(nameEl);

  const subLine = createElement('div');
  subLine.style.cssText = 'display: flex; gap: 8px; font-size: 11px; margin-top: 2px;';
  if (sizeText) {
    const sizeEl = createElement('span', [], sizeText);
    sizeEl.style.color = '#64748b';
    subLine.appendChild(sizeEl);
  }
  const badgeEl = createElement('span', [], badgeText);
  badgeEl.style.cssText = `font-weight: 500; color: ${badgeColor};`;
  subLine.appendChild(badgeEl);
  infoCol.appendChild(subLine);
  row.appendChild(infoCol);

  // Remove button
  const delBtn = createElement('button', ['btn', 'btn-danger', 'btn-sm'], '✕ Remove');
  delBtn.type = 'button';
  delBtn.title = 'Remove this file';
  delBtn.style.cssText = 'padding: 4px 8px; font-size: 12px; line-height: 1; flex-shrink: 0;';
  delBtn.addEventListener('click', onRemove);
  row.appendChild(delBtn);

  return row;
}

/**
 * Adds an empty link row to the external links list
 */
function handleAddLinkRow() {
  linksList.push({ label: '', url: '' });
  renderLinksList();
}

/**
 * Renders all external links input rows
 */
function renderLinksList() {
  if (!elements.linksListContainer) return;
  elements.linksListContainer.innerHTML = '';

  if (linksList.length === 0) {
    const emptyNotice = createElement('div', [], 'No external links added. Click "+ Add Link" above if you want to add one.');
    emptyNotice.style.cssText = 'font-size: 12px; color: var(--color-text-muted); font-style: italic; padding: 4px 0;';
    elements.linksListContainer.appendChild(emptyNotice);
    return;
  }

  linksList.forEach((linkItem, idx) => {
    const row = createElement('div');
    row.style.cssText = 'display: flex; gap: 8px; align-items: center;';

    // Label input
    const labelInput = createElement('input', ['form-control']);
    labelInput.type = 'text';
    labelInput.placeholder = 'Link Label (e.g. Schedule, Portal)';
    labelInput.value = linkItem.label || '';
    labelInput.style.cssText = 'flex: 1; background: #ffffff; font-size: 13px; padding: 6px 10px;';
    labelInput.addEventListener('input', (e) => {
      linkItem.label = e.target.value;
    });
    row.appendChild(labelInput);

    // URL input
    const urlInput = createElement('input', ['form-control']);
    urlInput.type = 'url';
    urlInput.placeholder = 'https://...';
    urlInput.value = linkItem.url || '';
    urlInput.style.cssText = 'flex: 2; background: #ffffff; font-size: 13px; padding: 6px 10px;';
    urlInput.addEventListener('input', (e) => {
      linkItem.url = e.target.value;
    });
    row.appendChild(urlInput);

    // Remove button
    const removeBtn = createElement('button', ['btn', 'btn-danger', 'btn-sm'], '✕');
    removeBtn.type = 'button';
    removeBtn.title = 'Remove this link';
    removeBtn.style.cssText = 'padding: 6px 10px; font-size: 12px; flex-shrink: 0;';
    removeBtn.addEventListener('click', () => {
      linksList.splice(idx, 1);
      renderLinksList();
    });
    row.appendChild(removeBtn);

    elements.linksListContainer.appendChild(row);
  });
}

/**
 * Opens Create Modal
 */
function openCreateModal() {
  elements.formModalTitle.textContent = 'New Announcement';
  elements.formId.value = '';
  elements.announcementForm.reset();
  elements.formCategory.value = 'General';
  
  selectedNewFiles = [];
  persistedFiles = [];
  linksList = [];
  renderFilesList();
  renderLinksList();

  // Auto-set publication date to today's current local datetime (disabled from manual editing)
  const now = new Date();
  now.setMinutes(now.getMinutes() - now.getTimezoneOffset());
  elements.formPublishedAt.value = now.toISOString().slice(0, 16);

  if (elements.formSendEmail) {
    elements.formSendEmail.checked = false;
    toggleEmailOptions(false);
    elements.formEmailRecipients.value = '';
  }

  clearValidationErrors();
  elements.formModal.classList.add('active');
  elements.formTitle.focus();
}

/**
 * Opens Edit Modal pre-populated with announcement data
 */
function openEditModal(item) {
  elements.formModalTitle.textContent = 'Edit Announcement';
  elements.formId.value = item._id || item.id;
  elements.formTitle.value = item.title || '';
  elements.formCategory.value = item.category || 'General';
  elements.formDescription.value = item.description || '';

  // Publication date is auto-filled and locked to maintain chronological consistency
  if (item.publishedAt) {
    const pub = new Date(item.publishedAt);
    pub.setMinutes(pub.getMinutes() - pub.getTimezoneOffset());
    elements.formPublishedAt.value = pub.toISOString().slice(0, 16);
  } else {
    const now = new Date();
    now.setMinutes(now.getMinutes() - now.getTimezoneOffset());
    elements.formPublishedAt.value = now.toISOString().slice(0, 16);
  }

  if (item.deadline) {
    const dead = new Date(item.deadline);
    dead.setMinutes(dead.getMinutes() - dead.getTimezoneOffset());
    elements.formDeadline.value = dead.toISOString().slice(0, 16);
  } else {
    elements.formDeadline.value = '';
  }

  elements.formPinned.checked = Boolean(item.pinned);

  if (elements.formSendEmail) {
    elements.formSendEmail.checked = false;
    toggleEmailOptions(false);
    elements.formEmailRecipients.value = '';
  }

  // Initialize multiple files
  selectedNewFiles = [];
  if (item.files && Array.isArray(item.files) && item.files.length > 0) {
    persistedFiles = item.files.map((f) => ({
      url: f.url,
      name: f.name || f.url.split('/').pop().split('?')[0],
      isImage: Boolean(f.isImage || /\.(jpe?g|png|gif|webp|svg)($|\?)/i.test(f.url)),
      size: f.size || 0,
    }));
  } else if (item.fileUrl) {
    persistedFiles = [
      {
        url: item.fileUrl,
        name: item.fileUrl.split('/').pop().split('?')[0],
        isImage: /\.(jpe?g|png|gif|webp|svg)($|\?)/i.test(item.fileUrl),
        size: 0,
      },
    ];
  } else {
    persistedFiles = [];
  }
  renderFilesList();

  // Initialize multiple links (Do NOT copy uploaded local files into linksList)
  if (item.links && Array.isArray(item.links) && item.links.length > 0) {
    linksList = item.links.map((l) => ({ label: l.label || '', url: l.url || '' }));
  } else if (item.attachmentUrl && /^https?:\/\//i.test(item.attachmentUrl) && !item.attachmentUrl.includes('/uploads/')) {
    linksList = [{ label: 'Document Link', url: item.attachmentUrl }];
  } else {
    linksList = [];
  }
  renderLinksList();

  clearValidationErrors();
  elements.formModal.classList.add('active');
  elements.formTitle.focus();
}

/**
 * Closes Form Modal and completely resets state
 */
function closeFormModal() {
  elements.formModal.classList.remove('active');
  elements.announcementForm.reset();
  elements.formId.value = '';
  if (elements.formSendEmail) {
    elements.formSendEmail.checked = false;
    toggleEmailOptions(false);
    elements.formEmailRecipients.value = '';
  }
  selectedNewFiles = [];
  persistedFiles = [];
  linksList = [];
  renderFilesList();
  renderLinksList();
  clearValidationErrors();
}

/**
 * Handles Form Submission (Create or Edit)
 */
async function handleFormSubmit(e) {
  e.preventDefault();
  clearValidationErrors();

  const id = elements.formId.value;
  const isEditing = Boolean(id);

  const title = elements.formTitle.value.trim();
  const description = elements.formDescription.value.trim();
  const category = elements.formCategory.value;
  const publishedAtRaw = elements.formPublishedAt.value;
  const deadlineRaw = elements.formDeadline.value;
  const pinned = elements.formPinned.checked;
  const sendEmail = elements.formSendEmail ? elements.formSendEmail.checked : false;
  const emailRecipientsRaw = elements.formEmailRecipients ? elements.formEmailRecipients.value : '';

  // Validation
  let hasError = false;
  if (!title) {
    elements.titleError.style.display = 'block';
    elements.formTitle.classList.add('is-invalid');
    hasError = true;
  }
  if (!description) {
    elements.descError.style.display = 'block';
    elements.formDescription.classList.add('is-invalid');
    hasError = true;
  }

  let validEmailList = [];
  if (sendEmail) {
    const { validEmails, invalidEmails } = parseEmailInput(emailRecipientsRaw);
    if (invalidEmails.length > 0) {
      showFieldEmailError(
        elements.formEmailRecipients,
        elements.emailRecipientsError,
        `Invalid email(s): ${invalidEmails.join(', ')}`
      );
      hasError = true;
    } else if (validEmails.length === 0) {
      showFieldEmailError(
        elements.formEmailRecipients,
        elements.emailRecipientsError,
        'Please enter at least one valid recipient email address.'
      );
      hasError = true;
    } else {
      validEmailList = validEmails;
    }
  }

  if (hasError) return;

  // Upload any newly selected files
  let allUploadedFiles = [...persistedFiles];

  if (selectedNewFiles.length > 0) {
    elements.saveBtn.disabled = true;
    elements.saveBtn.textContent = `Uploading ${selectedNewFiles.length} file(s)...`;
    try {
      const uploadResList = await api.uploadFiles(selectedNewFiles);
      const formattedUploads = uploadResList.map((res) => ({
        url: res.url,
        name: res.originalName || res.fileName,
        isImage: Boolean(res.isImage),
        size: res.size || 0,
      }));
      allUploadedFiles = [...allUploadedFiles, ...formattedUploads];
    } catch (uploadErr) {
      showAlert(`Upload failed: ${uploadErr.message}`, 'error');
      elements.saveBtn.disabled = false;
      elements.saveBtn.textContent = isEditing ? 'Save Changes' : 'Publish Announcement';
      return;
    }
  }

  // Filter valid external links
  const validLinks = linksList
    .map((l) => ({ label: l.label ? l.label.trim() : '', url: l.url ? l.url.trim() : '' }))
    .filter((l) => Boolean(l.url));

  // Primary URL references for backward compatibility
  const primaryFileUrl = allUploadedFiles.length > 0 ? allUploadedFiles[0].url : null;
  const primaryAttachmentUrl = validLinks.length > 0 ? validLinks[0].url : null;

  // Prepare full payload (save immediately without blocking on SMTP)
  const payload = {
    title,
    description,
    category,
    pinned,
    publishedAt: publishedAtRaw ? new Date(publishedAtRaw).toISOString() : new Date().toISOString(),
    deadline: deadlineRaw ? new Date(deadlineRaw).toISOString() : null,
    sourceUrl: null,
    fileUrl: primaryFileUrl,
    attachmentUrl: primaryAttachmentUrl,
    files: allUploadedFiles,
    links: validLinks,
  };

  // Set submitting state
  elements.saveBtn.disabled = true;
  elements.saveBtn.textContent = 'Saving to Database...';

  try {
    const res = isEditing
      ? await api.updateAnnouncement(id, payload)
      : await api.createAnnouncement(payload);

    const savedAnnouncement = res && res.data ? res.data : res;
    const savedId = savedAnnouncement?._id || savedAnnouncement?.id || id;
    const actionWord = isEditing ? 'updated' : 'created';

    showAlert(`Announcement "${title}" ${actionWord} successfully!`, 'success');
    closeFormModal();
    await loadAdminAnnouncements();

    // Dispatch email in background so the admin does not wait for SMTP
    if (sendEmail && savedId && validEmailList.length > 0) {
      sendEmailInBackground(savedId, title, validEmailList);
    }
  } catch (err) {
    console.error('[Form Submit Error]', err);
    if (err.status === 401) return handleAuthExpired();
    showAlert(`Failed to save announcement: ${err.message}`, 'error');
  } finally {
    elements.saveBtn.disabled = false;
    elements.saveBtn.textContent = 'Save Announcement';
  }
}

/**
 * Opens Delete Confirmation Dialog
 */
function openDeleteModal(item) {
  itemToDelete = item;
  elements.deleteNoticeTitle.textContent = item.title || 'Untitled Notice';
  elements.deleteModal.classList.add('active');
}

/**
 * Closes Delete Confirmation Dialog
 */
function closeDeleteModal() {
  itemToDelete = null;
  elements.deleteModal.classList.remove('active');
}

/**
 * Confirms deletion and makes DELETE request to backend
 */
async function handleConfirmDelete() {
  if (!itemToDelete) return;

  const id = itemToDelete._id || itemToDelete.id;
  const title = itemToDelete.title;

  elements.confirmDeleteBtn.disabled = true;
  elements.confirmDeleteBtn.textContent = 'Deleting...';

  try {
    await api.deleteAnnouncement(id);
    showAlert(`Announcement "${title}" was permanently removed.`, 'success');
    closeDeleteModal();
    await loadAdminAnnouncements();
  } catch (err) {
    if (err.status === 401) return handleAuthExpired();
    showAlert(`Failed to delete announcement: ${err.message}`, 'error');
  } finally {
    elements.confirmDeleteBtn.disabled = false;
    elements.confirmDeleteBtn.textContent = 'Delete Notice';
  }
}

/**
 * Helper to handle 401 session expiration
 */
function handleAuthExpired() {
  AuthStorage.clear();
  alert('Your administrative session has expired or is invalid. Please sign in again.');
  window.location.replace('admin-login.html');
}

/**
 * Clears form validation messages
 */
function clearValidationErrors() {
  elements.titleError.style.display = 'none';
  elements.descError.style.display = 'none';
  elements.formTitle.classList.remove('is-invalid');
  elements.formDescription.classList.remove('is-invalid');
  if (elements.emailRecipientsError && elements.formEmailRecipients) {
    elements.emailRecipientsError.style.display = 'none';
    elements.formEmailRecipients.classList.remove('is-invalid');
  }
}

/* ==========================================================================
   Email Notifications & Recently Sent Emails History Helpers
   ========================================================================== */

const EMAIL_INPUT_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/i;

function parseEmailInput(rawStr) {
  const parts = String(rawStr || '')
    .split(/[,;\n\r\s]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const validSet = new Set();
  const invalidEmails = [];

  for (const part of parts) {
    const normalized = part.toLowerCase();
    if (EMAIL_INPUT_REGEX.test(normalized)) {
      validSet.add(normalized);
    } else {
      invalidEmails.push(part);
    }
  }

  return { validEmails: Array.from(validSet), invalidEmails };
}

function showFieldEmailError(inputEl, errorEl, message) {
  if (errorEl) {
    errorEl.textContent = message;
    errorEl.style.display = 'block';
  }
  if (inputEl) {
    inputEl.classList.add('is-invalid');
  }
}

function toggleEmailOptions(show) {
  if (!elements.emailOptionsContainer) return;
  elements.emailOptionsContainer.style.display = show ? 'block' : 'none';
  if (show) {
    renderRecentChips({
      wrapEl: elements.recentRecipientsWrap,
      chipsEl: elements.recentRecipientsChips,
      inputEl: elements.formEmailRecipients,
    });
  } else if (elements.emailRecipientsError && elements.formEmailRecipients) {
    elements.emailRecipientsError.style.display = 'none';
    elements.formEmailRecipients.classList.remove('is-invalid');
  }
}

function addAllRecentToInput(inputEl) {
  if (!inputEl || recentRecipientsCache.length === 0) return;
  const { validEmails } = parseEmailInput(inputEl.value);
  const merged = Array.from(new Set([...validEmails, ...recentRecipientsCache]));
  inputEl.value = merged.join(', ');
}

function renderRecentChips({ wrapEl, chipsEl, inputEl }) {
  if (!wrapEl || !chipsEl || !inputEl) return;

  if (recentRecipientsCache.length === 0) {
    wrapEl.style.display = 'none';
    chipsEl.innerHTML = '';
    return;
  }

  wrapEl.style.display = 'block';
  chipsEl.innerHTML = '';

  const { validEmails: currentEmails } = parseEmailInput(inputEl.value);
  const activeSet = new Set(currentEmails);

  recentRecipientsCache.forEach((email) => {
    const isSelected = activeSet.has(email);
    const chip = createElement('button', [], `${isSelected ? '✓ ' : '+ '}${email}`);
    chip.type = 'button';
    chip.style.cssText = isSelected
      ? 'padding: 4px 10px; border-radius: 999px; border: 1px solid #0284c7; background: #0284c7; color: #ffffff; font-size: 12px; font-weight: 500; cursor: pointer;'
      : 'padding: 4px 10px; border-radius: 999px; border: 1px solid #bae6fd; background: #ffffff; color: #0369a1; font-size: 12px; font-weight: 500; cursor: pointer;';

    chip.addEventListener('click', () => {
      const { validEmails } = parseEmailInput(inputEl.value);
      const nextSet = new Set(validEmails);
      if (nextSet.has(email)) {
        nextSet.delete(email);
      } else {
        nextSet.add(email);
      }
      inputEl.value = Array.from(nextSet).join(', ');
      renderRecentChips({ wrapEl, chipsEl, inputEl });
    });

    chipsEl.appendChild(chip);
  });
}

async function loadRecentEmails() {
  try {
    const activity = await api.getRecentEmails();
    emailLogsCache = Array.isArray(activity.logs) ? activity.logs : [];
    recentRecipientsCache = Array.isArray(activity.recentRecipients) ? activity.recentRecipients : [];

    renderRecentEmailLogs(emailLogsCache);

    // Refresh chips if either modal is currently open
    if (elements.formSendEmail && elements.formSendEmail.checked) {
      renderRecentChips({
        wrapEl: elements.recentRecipientsWrap,
        chipsEl: elements.recentRecipientsChips,
        inputEl: elements.formEmailRecipients,
      });
    }
    if (elements.quickEmailModal && elements.quickEmailModal.classList.contains('active')) {
      renderRecentChips({
        wrapEl: elements.quickRecentRecipientsWrap,
        chipsEl: elements.quickRecentRecipientsChips,
        inputEl: elements.quickEmailRecipients,
      });
    }
  } catch (err) {
    console.error('[Load Recent Emails Error]', err);
    if (err.status === 401) handleAuthExpired();
  }
}

function renderRecentEmailLogs(logs) {
  if (!elements.recentEmailsTbody || !elements.recentEmailsCount) return;

  elements.recentEmailsCount.textContent = String(logs.length);
  elements.recentEmailsTbody.innerHTML = '';

  if (logs.length === 0) {
    elements.recentEmailsEmpty.style.display = 'block';
    elements.recentEmailsTableWrap.style.display = 'none';
    return;
  }

  elements.recentEmailsEmpty.style.display = 'none';
  elements.recentEmailsTableWrap.style.display = 'block';

  logs.forEach((log) => {
    const tr = createElement('tr');
    tr.style.borderBottom = '1px solid var(--color-border)';

    // 1. Sent At
    const tdDate = createElement('td');
    tdDate.style.cssText = 'padding: var(--space-3) var(--space-4); color: var(--color-text-muted); white-space: nowrap;';
    tdDate.textContent = formatDate(log.sentAt || log.createdAt, true);
    tr.appendChild(tdDate);

    // 2. Announcement Title & Category
    const tdNotice = createElement('td');
    tdNotice.style.padding = 'var(--space-3) var(--space-4)';
    const titleWrap = createElement('div', [], log.announcementTitle || 'Untitled');
    titleWrap.style.cssText = 'font-weight: 600; color: var(--color-text-main); margin-bottom: 2px;';
    tdNotice.appendChild(titleWrap);
    const cat = log.category || 'General';
    const catBadge = createElement('span', ['badge', `badge-${cat.toLowerCase()}`], cat);
    catBadge.style.fontSize = '11px';
    tdNotice.appendChild(catBadge);
    tr.appendChild(tdNotice);

    // 3. Recipients
    const tdRecip = createElement('td');
    tdRecip.style.padding = 'var(--space-3) var(--space-4)';
    const recipWrap = createElement('div');
    recipWrap.style.cssText = 'display: flex; flex-wrap: wrap; gap: 4px;';
    (log.recipients || []).forEach((email) => {
      const pill = createElement('span', [], email);
      pill.style.cssText = 'display: inline-block; padding: 2px 8px; border-radius: 999px; background: #f1f5f9; border: 1px solid #e2e8f0; font-size: 12px; color: #334155;';
      recipWrap.appendChild(pill);
    });
    tdRecip.appendChild(recipWrap);
    tr.appendChild(tdRecip);

    // 4. Attachments / Links Summary
    const tdAttach = createElement('td');
    tdAttach.style.cssText = 'padding: var(--space-3) var(--space-4); color: var(--color-text-muted); font-size: 12px;';
    const parts = [];
    if (log.attachmentCount > 0) parts.push(`${log.attachmentCount} file${log.attachmentCount > 1 ? 's' : ''}`);
    if (log.linkCount > 0) parts.push(`${log.linkCount} link${log.linkCount > 1 ? 's' : ''}`);
    tdAttach.textContent = parts.length > 0 ? parts.join(', ') : 'Text only';
    tr.appendChild(tdAttach);

    // 5. Status
    const tdStatus = createElement('td');
    tdStatus.style.padding = 'var(--space-3) var(--space-4)';
    const isSent = log.status === 'sent';
    const statusBadge = createElement('span', ['badge'], isSent ? 'Sent' : 'Failed');
    statusBadge.style.cssText = isSent
      ? 'background: #dcfce7; color: #15803d; font-weight: 600;'
      : 'background: #fee2e2; color: #b91c1c; font-weight: 600;';
    if (!isSent && log.errorMessage) {
      statusBadge.title = log.errorMessage;
    }
    tdStatus.appendChild(statusBadge);
    tr.appendChild(tdStatus);

    // 6. Actions (Resend / Delete Log)
    const tdActions = createElement('td');
    tdActions.style.cssText = 'padding: var(--space-3) var(--space-4); text-align: right; white-space: nowrap;';
    const btnGroup = createElement('div');
    btnGroup.style.cssText = 'display: inline-flex; gap: 6px;';

    const matchedNotice = announcementsCache.find((a) => (a._id || a.id) === log.announcementId);
    if (matchedNotice) {
      const resendBtn = createElement('button', ['btn', 'btn-secondary', 'btn-sm'], 'Resend');
      resendBtn.type = 'button';
      resendBtn.addEventListener('click', () => {
        openQuickEmailModal(matchedNotice, (log.recipients || []).join(', '));
      });
      btnGroup.appendChild(resendBtn);
    }

    const delLogBtn = createElement('button', ['btn', 'btn-danger', 'btn-sm'], 'Remove');
    delLogBtn.type = 'button';
    delLogBtn.addEventListener('click', () => handleDeleteEmailLog(log._id || log.id));
    btnGroup.appendChild(delLogBtn);

    tdActions.appendChild(btnGroup);
    tr.appendChild(tdActions);
    elements.recentEmailsTbody.appendChild(tr);
  });
}

async function handleDeleteEmailLog(logId) {
  if (!logId) return;
  try {
    await api.deleteEmailLog(logId);
    await loadRecentEmails();
  } catch (err) {
    if (err.status === 401) return handleAuthExpired();
    showAlert(`Failed to remove email log: ${err.message}`, 'error');
  }
}

function openQuickEmailModal(item, prefillRecipients = '') {
  if (!elements.quickEmailModal) return;
  quickEmailTargetItem = item;
  elements.quickEmailNoticeTitle.textContent = item.title || 'Untitled Notice';
  elements.quickEmailRecipients.value = prefillRecipients;
  elements.quickEmailError.style.display = 'none';
  elements.quickEmailRecipients.classList.remove('is-invalid');

  renderRecentChips({
    wrapEl: elements.quickRecentRecipientsWrap,
    chipsEl: elements.quickRecentRecipientsChips,
    inputEl: elements.quickEmailRecipients,
  });

  elements.quickEmailModal.classList.add('active');
  elements.quickEmailRecipients.focus();
}

function closeQuickEmailModal() {
  if (!elements.quickEmailModal) return;
  quickEmailTargetItem = null;
  elements.quickEmailModal.classList.remove('active');
  elements.quickEmailForm.reset();
  elements.quickEmailError.style.display = 'none';
  elements.quickEmailRecipients.classList.remove('is-invalid');
}

function handleQuickEmailSubmit(e) {
  e.preventDefault();
  if (!quickEmailTargetItem) return;

  elements.quickEmailError.style.display = 'none';
  elements.quickEmailRecipients.classList.remove('is-invalid');

  const { validEmails, invalidEmails } = parseEmailInput(elements.quickEmailRecipients.value);
  if (invalidEmails.length > 0) {
    showFieldEmailError(
      elements.quickEmailRecipients,
      elements.quickEmailError,
      `Invalid email(s): ${invalidEmails.join(', ')}`
    );
    return;
  }
  if (validEmails.length === 0) {
    showFieldEmailError(
      elements.quickEmailRecipients,
      elements.quickEmailError,
      'Please enter at least one valid recipient email address.'
    );
    return;
  }

  const noticeId = quickEmailTargetItem._id || quickEmailTargetItem.id;
  const noticeTitle = quickEmailTargetItem.title;

  closeQuickEmailModal();
  sendEmailInBackground(noticeId, noticeTitle, validEmails);
}

/**
 * Updates the persistent top email status notification bar
 */
function showEmailStatusBar(state, message) {
  if (!elements.emailStatusBar) return;
  clearTimeout(emailStatusHideTimer);

  const stylesByState = {
    sending: {
      bg: '#eff6ff',
      color: '#1e40af',
      border: '#93c5fd',
      iconHtml:
        '<span class="spinner" style="width:16px;height:16px;border-width:2.5px;margin:0;border-color:#bfdbfe;border-top-color:#2563eb;"></span>',
    },
    sent: {
      bg: 'var(--color-success-bg, #dcfce7)',
      color: 'var(--color-success-text, #166534)',
      border: 'var(--color-success-border, #86efac)',
      iconHtml: '<span style="font-size:16px;font-weight:700;">&#10003;</span>',
    },
    error: {
      bg: 'var(--color-danger-bg, #fee2e2)',
      color: 'var(--color-danger-text, #991b1b)',
      border: 'var(--color-danger-border, #fca5a5)',
      iconHtml: '<span style="font-size:16px;font-weight:700;">&#9888;</span>',
    },
  };

  const style = stylesByState[state] || stylesByState.sending;
  elements.emailStatusBar.style.display = 'flex';
  elements.emailStatusBar.style.backgroundColor = style.bg;
  elements.emailStatusBar.style.color = style.color;
  elements.emailStatusBar.style.border = `1px solid ${style.border}`;
  elements.emailStatusIcon.innerHTML = style.iconHtml;
  elements.emailStatusText.textContent = message;
}

function hideEmailStatusBar() {
  clearTimeout(emailStatusHideTimer);
  if (elements.emailStatusBar) {
    elements.emailStatusBar.style.display = 'none';
  }
}

/**
 * Sends announcement email asynchronously without blocking the Admin UI
 */
async function sendEmailInBackground(announcementId, title, recipients) {
  const seq = ++emailStatusSeq;
  const recipientCount = recipients.length;

  showEmailStatusBar(
    'sending',
    `Sending email for "${title}" to ${recipientCount} recipient${recipientCount > 1 ? 's' : ''}...`
  );

  try {
    await api.sendAnnouncementEmail(announcementId, recipients);
    if (seq === emailStatusSeq) {
      showEmailStatusBar(
        'sent',
        `Email sent for "${title}" to ${recipientCount} recipient${recipientCount > 1 ? 's' : ''}!`
      );
      emailStatusHideTimer = setTimeout(() => {
        if (seq === emailStatusSeq) hideEmailStatusBar();
      }, 5000);
    }
    await loadRecentEmails();
  } catch (err) {
    if (err.status === 401) return handleAuthExpired();
    if (seq === emailStatusSeq) {
      showEmailStatusBar('error', `Email failed for "${title}": ${err.message}`);
      emailStatusHideTimer = setTimeout(() => {
        if (seq === emailStatusSeq) hideEmailStatusBar();
      }, 8000);
    }
    await loadRecentEmails();
  }
}

/**
 * Displays top alert banner
 */
function showAlert(message, type = 'success') {
  elements.alertBanner.textContent = message;
  elements.alertBanner.className = `alert alert-${type}`;
  elements.alertBanner.style.display = 'block';

  // Auto hide after 5 seconds
  setTimeout(() => {
    elements.alertBanner.style.display = 'none';
  }, 5000);
}

function hideAllStates() {
  elements.loadingState.style.display = 'none';
  elements.emptyState.style.display = 'none';
  elements.tableWrapper.style.display = 'none';
}

function showLoading() {
  hideAllStates();
  elements.loadingState.style.display = 'flex';
}

function showEmpty() {
  hideAllStates();
  elements.emptyState.style.display = 'flex';
}

document.addEventListener('DOMContentLoaded', initAdmin);
