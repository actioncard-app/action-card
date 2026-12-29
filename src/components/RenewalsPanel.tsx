import { useUpdateBlocker, duringWrite } from '../lib/update';
import { useContext, useEffect, useState } from 'react';
import type { UiLangCode } from '../lib/types';
import {
  allowedStages, buildRenewalIcs,
  defaultActByDate,
  FREE_RENEWAL_REMINDER_DAYS,
  groupRenewals,
  loadRenewals,
  PRO_DEFAULT_RENEWAL_REMINDER_DAYS,
  removeRenewal,
  RENEWAL_CATEGORIES,
  RENEWAL_REMINDER_DAYS,
  renewalTargetIso,
  setRenewalStatus,
  upsertRenewal,
  type RenewalCategory,
  type RenewalItem,
} from '../lib/renewals';
import { deliverFile } from '../lib/backup';
import { daysUntil } from '../lib/extract';
import { formatDateShort } from '../lib/templates';
import { canAddRenewal, coreLimited } from '../lib/limits';
import { isNative, hasDeferredReminders, cancelRenewalReminders, scheduleRenewalReminderResult, tapFeedback } from '../lib/native';
import { renewalCategoryLabel, tv11 } from '../lib/v11-copy';
import { Paywall, ProCtx } from './ProPanel';
import { countdown } from './CardView';
import { IconCalendar, IconCheck, IconPlus, IconStar, IconTrash } from './Icons';
import { useT } from '../lib/i18n';

const PRO_ONLY_STAGES = new Set([180, 90, 60]);

export default function RenewalsPanel({ userLanguage }: { userLanguage: UiLangCode }) {
  const t = useT();
  const pro = useContext(ProCtx);
  const limited = coreLimited(pro.owned);
  const [items, setItems] = useState<RenewalItem[]>([]);
  const [openForm, setOpenForm] = useState(false);
  useUpdateBlocker(openForm);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [wall, setWall] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [confirmDel, setConfirmDel] = useState<string | null>(null);

  const storageError = () => setMsg(tv11(userLanguage, 'storage_error'));
  useEffect(() => {
    try { setItems(loadRenewals()); } catch { storageError(); }
  }, []);

  // form fields
  const [category, setCategory] = useState<RenewalCategory>('residence_permit');
  const [title, setTitle] = useState('');
  const [issuer, setIssuer] = useState('');
  const [documentNumber, setDocumentNumber] = useState('');
  const [expiryDate, setExpiryDate] = useState('');
  const [actByDate, setActByDate] = useState('');
  const [actByTouched, setActByTouched] = useState(false);
  const [reminderDays, setReminderDays] = useState<number[]>(() =>
    limited ? [...FREE_RENEWAL_REMINDER_DAYS] : [...PRO_DEFAULT_RENEWAL_REMINDER_DAYS],
  );
  const [notes, setNotes] = useState('');
  const [formErr, setFormErr] = useState<string | null>(null);
  const [titleErr, setTitleErr] = useState<string | null>(null);

  useEffect(() => {
    if (!actByTouched && expiryDate) {
      setActByDate(defaultActByDate(expiryDate, category));
    }
  }, [expiryDate, category, actByTouched]);

  const resetForm = () => {
    setEditingId(null);
    setCategory('residence_permit');
    setTitle('');
    setIssuer('');
    setDocumentNumber('');
    setExpiryDate('');
    setActByDate('');
    setActByTouched(false);
    setReminderDays(limited ? [...FREE_RENEWAL_REMINDER_DAYS] : [...PRO_DEFAULT_RENEWAL_REMINDER_DAYS]);
    setNotes('');
    setOpenForm(false);
    setFormErr(null);
    setTitleErr(null);
  };

  const startAdd = () => {
    if (!canAddRenewal(pro.owned, items.length)) {
      setWall(true);
      return;
    }
    resetForm();
    setMsg(null);
    setOpenForm(true);
  };

  const startEdit = (item: RenewalItem) => {
    setEditingId(item.id);
    setCategory(item.category);
    setTitle(item.title);
    setIssuer(item.issuer ?? '');
    setDocumentNumber(item.documentNumber ?? '');
    setExpiryDate(item.expiryDate);
    setActByDate(item.actByDate);
    setActByTouched(item.actByDate !== defaultActByDate(item.expiryDate, item.category));
    setReminderDays([...item.reminderDays]);
    setNotes(item.notes ?? '');
    setFormErr(null);
    setTitleErr(null);
    setMsg(null);
    setOpenForm(true);
  };

  const toggleDay = (d: number) => {
    if (limited && !reminderDays.includes(d) && PRO_ONLY_STAGES.has(d)) {
      setWall(true);
      return;
    }
    setReminderDays((prev) => (prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d].sort((a, b) => b - a)));
  };

  const saveForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) { setTitleErr(tv11(userLanguage, 'title_required')); return; }
    setTitleErr(null);
    if (!expiryDate) return;
    if (actByDate > expiryDate) { setFormErr(tv11(userLanguage, 'invalid_dates')); return; }
    setFormErr(null);
    let stored: RenewalItem[];
    try { stored = loadRenewals(); } catch { return storageError(); }
    if (!stored.some(r => r.id === editingId) && !canAddRenewal(pro.owned, stored.length)) { setWall(true); return; }
    const id = editingId ?? (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `ren-${Date.now()}`);
    const existing = stored.find((x) => x.id === id);
    const item: RenewalItem = {
      id,
      createdAt: existing?.createdAt ?? Date.now(),
      category,
      title: title.trim(),
      issuer: issuer.trim() || undefined,
      documentNumber: documentNumber.trim() || undefined,
      expiryDate,
      actByDate: actByDate || defaultActByDate(expiryDate, category),
      reminderDays,
      notes: notes.trim() || undefined,
      status: existing?.status ?? 'active',
    };
    try { setItems(upsertRenewal(item)); } catch { return storageError(); }
    resetForm();
    await duringWrite(() => updateAlerts(item));
  };

  const updateAlerts = async (item: RenewalItem) => {
    setMsg(null);
    const stages = allowedStages(item.reminderDays, limited);
    try {
      if (item.status === 'renewed' || !stages.length) {
        await cancelRenewalReminders(item.id);
        if (item.status === 'active') setMsg(tv11(userLanguage, 'saved_silent'));
      } else {
        const { count, denied } = await scheduleRenewalReminderResult(item.id, renewalTargetIso(item), stages, item.title,
          () => tv11(userLanguage, 'renewal_actby') + ' ' + formatDateShort(item.actByDate, userLanguage));
        if (denied) setMsg(tv11(userLanguage, 'rem_denied'));
        else if (count) setMsg(t('rem_set_custom', { n: count }));
        else if (!hasDeferredReminders('renewal:' + item.id)) {
          setMsg((isNative() ? t('rem_none') : tv11(userLanguage, 'web_reminder')) + ' ' + tv11(userLanguage, 'export_ics'));
        }
      }
    } catch { setMsg(t('renewal_alert_error')); }
    tapFeedback();
  };

  const toggleStatus = async (item: RenewalItem) => {
    const status = item.status === 'renewed' ? 'active' : 'renewed';
    try { setItems(setRenewalStatus(item.id, status)); } catch { return storageError(); }
    await duringWrite(() => updateAlerts({ ...item, status }));
  };

  const delItem = async (id: string) => {
    try { setItems(removeRenewal(id)); } catch { return storageError(); }
    setConfirmDel(null);
    await cancelRenewalReminders(id).catch(() => setMsg(tv11(userLanguage, 'cancel_failed')));
  };

  const exportIcs = async (item: RenewalItem) => {
    const ics = buildRenewalIcs({ ...item, reminderDays: allowedStages(item.reminderDays, limited) });
    const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
    try { await deliverFile(blob, `LetterScan-${item.category}-${item.expiryDate}.ics`); }
    catch { setMsg(tv11(userLanguage, 'calendar_failed')); }
  };

  const days = new Intl.NumberFormat(userLanguage, { style: 'unit', unit: 'day', unitDisplay: 'narrow' });
  const grouped = groupRenewals(items);
  const sections: [string, string, RenewalItem[]][] = [
    ['urgent', tv11(userLanguage, 'renewal_urgent'), grouped.urgent],
    ['upcoming', tv11(userLanguage, 'renewal_upcoming'), grouped.upcoming],
    ['renewed', tv11(userLanguage, 'renewal_done'), grouped.renewed],
  ];

  return (
    <div className="renewals-panel" data-testid="renewals-panel">
      <div className="renewals-head">
        <div>
          <p className="small muted" style={{ margin: '0 0 8px' }}>{tv11(userLanguage, 'renewals_sub')}</p>
          {limited && <p className="small muted" style={{ margin: '0 0 8px' }}>{tv11(userLanguage, 'renewal_pro_hint')}</p>}
        </div>
        <button className="btn small primary" onClick={startAdd} data-testid="add-renewal-btn">
          <IconPlus size={16} /> {tv11(userLanguage, 'add_renewal')}
        </button>
      </div>

      {msg && <div className="alert info small" role="status">{msg}</div>}

      {openForm && (
        <form className="panel v11-form" onSubmit={saveForm} data-testid="renewal-form">
          {formErr && <div className="alert error small" role="alert" data-testid="renewal-form-error">{formErr}</div>}
          <div className="v11-form-grid">
            <label className="v11-field">
              <span className="small muted">{t('doc_type')}</span>
              <select value={category} onChange={(e) => setCategory(e.target.value as RenewalCategory)} data-testid="renewal-category">
                {RENEWAL_CATEGORIES.map((c) => (
                  <option key={c} value={c}>{renewalCategoryLabel(c, userLanguage)}</option>
                ))}
              </select>
            </label>
            <label className="v11-field">
              <span className="small muted">{tv11(userLanguage, 'renewal_title')}</span>
              <input type="text" value={title} onChange={(e) => { setTitle(e.target.value); setTitleErr(null); }} placeholder={tv11(userLanguage, 'renewal_title')} data-testid="renewal-title" />
              {titleErr && <span className="small form-error" role="alert" data-testid="renewal-title-error">{titleErr}</span>}
            </label>
            <label className="v11-field">
              <span className="small muted">{tv11(userLanguage, 'renewal_issuer')}</span>
              <input type="text" value={issuer} onChange={(e) => setIssuer(e.target.value)} placeholder={tv11(userLanguage, 'renewal_issuer')} data-testid="renewal-issuer" />
            </label>
            <label className="v11-field">
              <span className="small muted">{tv11(userLanguage, 'renewal_docno')}</span>
              <input type="text" value={documentNumber} onChange={(e) => setDocumentNumber(e.target.value)} placeholder={tv11(userLanguage, 'renewal_docno')} />
            </label>
            <label className="v11-field">
              <span className="small muted">{tv11(userLanguage, 'renewal_expiry')}</span>
              <input type="date" required value={expiryDate} onChange={(e) => setExpiryDate(e.target.value)} data-testid="renewal-expiry" />
            </label>
            <label className="v11-field">
              <span className="small muted">{tv11(userLanguage, 'renewal_actby')}</span>
              <input type="date" required value={actByDate} onChange={(e) => { setActByTouched(true); setActByDate(e.target.value); }} data-testid="renewal-actby" />
            </label>
          </div>
          <div className="v11-field" style={{ marginTop: 10 }}>
            <span className="small muted">{tv11(userLanguage, 'renewal_reminders')}</span>
            <div className="chip-row" data-testid="renewal-stage-chips">
              {RENEWAL_REMINDER_DAYS.map((d) => {
                const active = reminderDays.includes(d);
                const locked = limited && !reminderDays.includes(d) && PRO_ONLY_STAGES.has(d);
                return (
                  <button
                    type="button"
                    key={d}
                    className={`pill-btn ${active ? 'active' : ''}`}
                    onClick={() => toggleDay(d)}
                    data-testid={`renewal-stage-${d}`}
                  >
                    {locked && <IconStar size={12} />} {days.format(d)}
                  </button>
                );
              })}
            </div>
          </div>
          <label className="v11-field" style={{ marginTop: 10 }}>
            <span className="small muted">{tv11(userLanguage, 'manual_notes')}</span>
            <input type="text" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={tv11(userLanguage, 'manual_notes')} />
          </label>
          <div className="row-btns" style={{ marginTop: 12 }}>
            <button type="submit" className="btn small primary" data-testid="renewal-save">{tv11(userLanguage, 'manual_save')}</button>
            <button type="button" className="btn small ghost" onClick={resetForm}>{t('cancel')}</button>
          </div>
        </form>
      )}

      {items.length === 0 && !openForm && (
        <div className="empty" data-testid="renewal-empty">
          <span className="empty-ic" aria-hidden><IconCalendar size={26} /></span>
          {tv11(userLanguage, 'renewal_empty')}
        </div>
      )}

      {sections.filter(([, , list]) => list.length > 0).map(([key, label, list]) => (
        <section key={key} className={`hist-group ${key}`} data-testid={`renewal-group-${key}`}>
          <h3 className="hist-head">{label} <span className="hist-count">{list.length}</span></h3>
          <ul className="hist-list">
            {list.map((item) => {
              const target = renewalTargetIso(item);
              const d = daysUntil(target);
              const cd = countdown(d, t);
              return (
                <li key={item.id} className="renewal-card" data-testid="renewal-item">
                  <div className="renewal-top">
                    <div>
                      <span className="status-badge st-cat">{renewalCategoryLabel(item.category, userLanguage)}</span>
                      {item.status === 'renewed' && <span className="status-badge st-resolved" style={{ marginLeft: 6 }}>{tv11(userLanguage, 'renewal_done')}</span>}
                      <div className="hist-type" style={{ marginTop: 4 }}>{item.title}</div>
                      {item.issuer && <div className="small muted">{item.issuer}{item.documentNumber ? ` · ${item.documentNumber}` : ''}</div>}
                    </div>
                  </div>
                  <div className="renewal-dates small">
                    <span><strong>{tv11(userLanguage, 'renewal_actby')}:</strong> {formatDateShort(item.actByDate, userLanguage)} {item.status !== 'renewed' && <span className={`days ${cd.cls}`}>{cd.txt}</span>}</span>
                    <span><strong>{tv11(userLanguage, 'renewal_expiry')}:</strong> {formatDateShort(item.expiryDate, userLanguage)}</span>
                    <span className="muted">{tv11(userLanguage, 'renewal_reminders')}: {allowedStages(item.reminderDays, limited).map(days.format).join(', ')}</span>
                  </div>
                  {item.notes && <p className="small muted" style={{ margin: '6px 0 0' }}>{item.notes}</p>}
                  <div className="row-btns" style={{ marginTop: 10 }}>
                    <button className="btn tiny secondary" onClick={() => toggleStatus(item)} data-testid="renewal-toggle-status">
                      <IconCheck size={14} /> {item.status === 'renewed' ? tv11(userLanguage, 'reopen_renewal') : tv11(userLanguage, 'mark_renewed')}
                    </button>
                    <button className="btn tiny ghost" onClick={() => startEdit(item)} data-testid="renewal-edit">{tv11(userLanguage, 'edit_btn')}</button>
                    <button className="btn tiny ghost" onClick={() => exportIcs(item)}>{tv11(userLanguage, 'export_ics')}</button>
                    {confirmDel === item.id ? (
                      <>
                        <button className="btn tiny danger" onClick={() => delItem(item.id)} data-testid="renewal-confirm-delete">{t('delete')}</button>
                        <button className="btn tiny ghost" onClick={() => setConfirmDel(null)}>{t('keep')}</button>
                      </>
                    ) : (
                      <button className="btn tiny ghost" onClick={() => setConfirmDel(item.id)} aria-label={t('delete')} data-testid="renewal-delete"><IconTrash size={14} /></button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      ))}

      {wall && <Paywall onClose={() => setWall(false)} />}
    </div>
  );
}
