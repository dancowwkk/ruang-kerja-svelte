import './actionFeedback.css';

const saved = {
  wikiDelete: 'Tautan Wiki dihapus.', hideExample: 'Contoh disembunyikan.',
  profileGoal: 'Target kerja disimpan.', profileFile: 'Dokumen profil ditambahkan.',
  clockIn: 'Absen masuk tercatat.', clockOut: 'Absen pulang tercatat.',
  startOvertime: 'Waktu mulai lembur tercatat.', reviewOvertime: 'Hasil review lembur disimpan.',
  taskUpdate: 'Perkembangan tugas disimpan.', taskDecision: 'Hasil review tugas disimpan.',
  comment: 'Komentar terkirim.', claimSubmit: 'Reimburse diajukan ke HR.',
  claimReview: 'Hasil review reimburse disimpan.', claimAccrue: 'Kewajiban reimburse dibukukan.',
  claimPay: 'Pembayaran reimburse tercatat.', accurateApply: 'Impor akun Accurate selesai.',
  bookingEdit: 'Perubahan booking disimpan.', bookingCancel: 'Booking dibatalkan.',
  budgetSave: 'Anggaran disimpan.', bankUnmatch: 'Pencocokan bank dibatalkan.',
  bankRecord: 'Transaksi bank dicatat.', bankMatch: 'Transaksi bank dicocokkan.',
  otaPlan: 'Booking dibuat.', otaInstallment: 'Pembayaran booking tercatat.',
  otaReceive: 'Penerimaan tercatat.', otaCheckout: 'Check-out tercatat.',
  otaPayout: 'Pembayaran mitra tercatat.', agendaPayBill: 'Pembayaran tagihan tercatat.',
  master: 'Data master keuangan disimpan.', save: 'Draf transaksi disimpan.',
  voidDraft: 'Draf dibatalkan.', submit: 'Transaksi diajukan.', upload: 'Lampiran tersimpan.',
  party: 'Data mitra disimpan.', return: 'Transaksi dikembalikan.',
  post: 'Transaksi dibukukan.', reverse: 'Pembalikan transaksi tercatat.', close: 'Periode ditutup.'
};

const settings = {
  employee: 'Karyawan terdaftar.', linkEmail: 'Email karyawan terhubung.',
  correctEmail: 'Email karyawan diperbarui. Undangan siap dikirim ke alamat baru.',
  profile: 'Profil karyawan disimpan.', assignment: 'Penugasan disimpan.',
  permission: 'Izin tindakan disimpan.', schedule: 'Jam kerja dan lembur disimpan.',
  company: 'Pengaturan perusahaan disimpan.', division: 'Divisi disimpan.',
  outlet: 'Unit kerja disimpan.', role: 'Peran disimpan.'
};

let stack;
let observer;
function positionStack() {
  const dialogs = Array.from(document.querySelectorAll('dialog[open]'));
  const parent = dialogs.at(-1) || document.body;
  if (stack.parentElement !== parent) parent.append(stack);
  if (stack.showPopover && !stack.matches(':popover-open')) stack.showPopover();
}

export function clearFeedback() {
  observer?.disconnect();
  stack?.remove();
  stack = null;
}

export function showFeedback(message, tone = 'success') {
  if (!stack) {
    stack = document.createElement('div');
    stack.className = 'rk-feedback-stack';
    stack.setAttribute('popover', 'manual');
    observer = new MutationObserver(positionStack);
    observer.observe(document.body, {subtree: true, attributes: true, attributeFilter: ['open']});
  }
  positionStack();
  const card = document.createElement('div');
  card.className = 'rk-feedback-card';
  card.dataset.tone = tone;
  const mark = document.createElement('span');
  mark.className = 'rk-feedback-mark';
  mark.textContent = tone === 'success' ? '✓' : '!';
  mark.setAttribute('aria-hidden', 'true');
  const text = document.createElement('span');
  text.setAttribute('role', tone === 'error' ? 'alert' : 'status');
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'rk-feedback-close';
  close.setAttribute('aria-label', 'Tutup pemberitahuan');
  close.textContent = '×';
  card.append(mark, text, close);
  stack.append(card);
  text.textContent = message;

  let timer;
  const dismiss = () => {
    clearTimeout(timer);
    card.remove();
    if (stack && !stack.childElementCount) clearFeedback();
  };
  const schedule = () => {
    clearTimeout(timer);
    if (!card.matches(':hover, :focus-within')) timer = setTimeout(dismiss, tone === 'success' ? 5500 : 12000);
  };
  close.onclick = dismiss;
  card.onmouseenter = () => clearTimeout(timer);
  card.onmouseleave = schedule;
  card.addEventListener('focusin', () => clearTimeout(timer));
  card.addEventListener('focusout', () => queueMicrotask(schedule));
  schedule();
}

export function actionSucceeded(action, payload, result) {
  if (action === 'inviteEmployee' || result?.invitation) {
    const message = result?.invitation || 'Status pengiriman belum tersedia. Periksa email penerima.';
    const prefix = action === 'configure' ? (settings[payload.kind] || 'Profil tersimpan.') + ' ' : '';
    // The deployed function returns a human-readable delivery result, including SMTP failures.
    const sent = /^(Undangan telah dikirim ke |Tautan untuk mengatur password telah diminta untuk )/.test(message);
    showFeedback(prefix + message, sent ? 'success' : 'warning');
    return;
  }
  const entity = {taskSave: payload.parent ? 'Subtugas' : 'Tugas', projectSave: 'Proyek',
    wikiSave: 'Tautan Wiki', claimSave: 'Draf reimburse'}[action];
  if (entity) return showFeedback(entity + (payload.id ? ' diperbarui.' : ' dibuat.'));
  if (action === 'configure') return showFeedback(settings[payload.kind] || 'Pengaturan disimpan.');
  showFeedback(saved[action] || 'Perubahan disimpan.');
}
