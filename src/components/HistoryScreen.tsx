import { useUpdateBlocker, duringWrite } from '../lib/update';
import { useContext, useEffect, useRef, useState } from 'react';
import { cancelCardReminders, isNative } from '../lib/native';
import { CARD_STATUSES, DOC_TYPES, type CardStatus, type DocType, type SavedCard, type UiLangCode } from '../lib/types';
import { listCards, deleteCard, saveCard } from '../lib/db';
import { typeLabelUi, formatDateShort, formatAmount } from '../lib/templates';
import { daysUntil } from '../lib/extract';
import { actionDate, parseManualAmount, cardStatus, createManualSavedCard, dashboardGroups, filterCards, groupCards, isCardDone, type DashboardFilter } from '../lib/saved';
import { canSaveAnother, coreLimited } from '../lib/limits';
import { statusLabel, tv11 } from '../lib/v11-copy';
import { countdown } from './CardView';
import { IconTrash, IconStack, IconCalendar, IconCoins, IconAlert, IconPlus, IconSearch } from './Icons';
import { isInstalled, isStoragePersisted } from '../lib/session';
import { useT } from '../lib/i18n';
import { BundleButton } from './BackupPanel';
import { Paywall, ProCtx } from './ProPanel';
import RenewalsPanel from './RenewalsPanel';

export default function HistoryScreen({ onOpen, onDeleted, userLanguage }: { onDeleted: (id: string) => void; onOpen: (c: SavedCard) => void; userLanguage: UiLangCode }) {
  const t = useT();
  const pro = useContext(ProCtx);
  const [view, setView] = useState<'letters' | 'renewals'>('letters');
  const [cards, setCards] = useState<SavedCard[] | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [selecting, setSelecting] = useState(false);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const toggle = (id: string) => setSel((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const [filter, setFilter] = useState<DashboardFilter>('all');
  const [query, setQuery] = useState('');
  const [showManual, setShowManual] = useState(false);
  useUpdateBlocker(showManual);
  const [wall, setWall] = useState(false);

  // manual obligation form state
  const [manualError, setManualError] = useState('');
  const [mTitle, setMTitle] = useState('');
  const [mSender, setMSender] = useState('');
  const [mType, setMType] = useState<DocType>('utility_bill');
  const [mDeadline, setMDeadline] = useState('');
  const [mAmount, setMAmount] = useState('');
  const [mCurrency, setMCurrency] = useState('EUR');
  const [mRef, setMRef] = useState('');
  const [mStatus, setMStatus] = useState<CardStatus>('action_required');
  const [mNotes, setMNotes] = useState('');

  useEffect(() => { isStoragePersisted().then(setPersisted); }, []);
  const installed = isInstalled() || isNative(); // the iOS app's storage is not evicted like a browser tab's
  const [storageError, setStorageError] = useState('');
  const refresh = () => listCards().then(items => { setCards(items); setStorageError(''); })
    .catch(() => setStorageError(tv11(userLanguage, 'storage_error')));
  useEffect(() => { refresh(); }, []);

  const openManualForm = () => {
    if (cards && coreLimited(pro.owned) && !canSaveAnother(pro.owned, cards.length)) {
      setWall(true);
      return;
    }
    setManualError('');
    setShowManual(true);
  };

  const submitting = useRef(false);
  const [manualPending, setManualPending] = useState(false);
  const saveManual = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting.current) return;
    if (!mTitle.trim()) return setManualError(tv11(userLanguage, 'title_required'));
    if (cards && coreLimited(pro.owned) && !canSaveAnother(pro.owned, cards.length)) {
      setWall(true);
      return;
    }
    const amt = parseManualAmount(mAmount);
    if (mAmount.trim() && !amt) return setManualError(tv11(userLanguage, 'amount_invalid'));
    if (amt && (!/^[A-Z]{3}$/.test(mCurrency) || (Intl.supportedValuesOf && !Intl.supportedValuesOf('currency').includes(mCurrency)))) return setManualError(tv11(userLanguage, 'currency_invalid'));
    setManualError('');
    const item = createManualSavedCard({
      title: mTitle,
      sender: mSender,
      docType: mType,
      deadlineIso: mDeadline,
      amount: amt !== null && Number.isFinite(amt) ? amt : null,
      currency: mCurrency,
      reference: mRef,
      status: mStatus,
      notes: mNotes,
      userLanguage,
    });
    submitting.current = true;
    setManualPending(true);
    try {
      if (coreLimited(pro.owned) && !canSaveAnother(pro.owned, (await listCards()).length)) {
        setWall(true);
        return;
      }
      await duringWrite(() => saveCard(item));
      await refresh();
    } catch {
      setManualError(tv11(userLanguage, 'storage_error'));
      return;
    } finally {
      submitting.current = false;
      setManualPending(false);
    }
    setMTitle(''); setMSender(''); setMDeadline(''); setMAmount(''); setMRef(''); setMNotes(''); setMStatus('action_required');
    setShowManual(false);
  };

  const handleDelete = async (id: string) => {
    try { await deleteCard(id); }
    catch { setStorageError(tv11(userLanguage, 'storage_error')); return; }
    onDeleted(id);
    setCards(items => items?.filter(item => item.id !== id) ?? null);
    await cancelCardReminders(id).catch(() => alert(tv11(userLanguage, 'cancel_failed')));
    setConfirm(null);
    refresh();
  };

  if (storageError) return <div className="history screen">
    <h2>{t('saved_cards')}</h2>
    <p role="alert">{storageError}</p>
    <button className="btn secondary" onClick={refresh}>{tv11(userLanguage, 'retry')}</button>
  </div>;
  if (!cards) return <div className="history screen"><h2>{t('saved_cards')}</h2><div className="sk sk-block" aria-label={t('loading')} /></div>;

  const dash = dashboardGroups(filterCards(cards, 'all', query, userLanguage));
  const waitingOverdue = groupCards(dash.waiting).overdue.length;
  const visible = filterCards(cards, filter, query, userLanguage);
  const g = groupCards(visible);

  return (
    <div className="history screen" data-testid="history">
      <div className="saved-head-row">
        <h2>{view === 'letters' ? t('saved_cards') : tv11(userLanguage, 'renewals_title')}</h2>
        <div className="seg-tabs" role="tablist" aria-label={t('saved_cards')}>
          <button
            role="tab"
            aria-selected={view === 'letters'}
            className={`seg-btn ${view === 'letters' ? 'active' : ''}`}
            onClick={() => setView('letters')}
            data-testid="saved-view-letters"
          >
            {tv11(userLanguage, 'view_letters')}
          </button>
          <button
            role="tab"
            aria-selected={view === 'renewals'}
            className={`seg-btn ${view === 'renewals' ? 'active' : ''}`}
            onClick={() => setView('renewals')}
            data-testid="saved-view-renewals"
          >
            {tv11(userLanguage, 'view_renewals')}
          </button>
        </div>
      </div>

      {view === 'renewals' ? (
        <RenewalsPanel userLanguage={userLanguage} />
      ) : (
        <>
          <p className="small muted">{t(isNative() ? 'stored_only_app' : 'stored_only')}</p>
          {!installed && persisted !== true && (
            <div className="keep-hint small" role="note" data-testid="storage-hint">
              <IconAlert size={18} />
              <span>{t('storage_hint')}</span>
            </div>
          )}

          {cards.length > 0 && (
            <div className="dash-grid" data-testid="paperwork-dashboard">
              <button
                className={`dash-tile ${filter === 'needs_action' ? 'active' : ''} ${dash.overdueCount > 0 ? 'has-overdue' : ''}`}
                onClick={() => setFilter(filter === 'needs_action' ? 'all' : 'needs_action')}
                data-testid="dash-needs-action"
              >
                <span className="dash-num">{dash.needsAction.length}</span>
                <span className="dash-lbl">{tv11(userLanguage, 'dash_needs_action')}</span>
                {dash.overdueCount > 0 && <span className="dash-over">{tv11(userLanguage, 'dash_overdue_badge', { n: dash.overdueCount })}</span>}
              </button>
              <button
                className={`dash-tile ${filter === 'waiting' ? 'active' : ''}`}
                onClick={() => setFilter(filter === 'waiting' ? 'all' : 'waiting')}
                data-testid="dash-waiting"
              >
                <span className="dash-num">{dash.waiting.length}</span>
                <span className="dash-lbl">{tv11(userLanguage, 'dash_waiting')}</span>
                {waitingOverdue > 0 && <span className="dash-over">{tv11(userLanguage, 'dash_overdue_badge', { n: waitingOverdue })}</span>}
              </button>
              <button
                className={`dash-tile ${filter === 'done' ? 'active' : ''}`}
                onClick={() => setFilter(filter === 'done' ? 'all' : 'done')}
                data-testid="dash-done"
              >
                <span className="dash-num">{dash.done.length}</span>
                <span className="dash-lbl">{tv11(userLanguage, 'dash_done')}</span>
              </button>
            </div>
          )}

          <div className="row-btns hist-tools" data-testid="saved-tools">
            <button className="btn small secondary" onClick={openManualForm} data-testid="add-manual-btn">
              <IconPlus size={16} /> {tv11(userLanguage, 'add_manual')}
            </button>
            <BundleButton cards={visible} selected={selecting ? cards.filter((c) => sel.has(c.id)) : undefined} />
            {cards.length > 0 && (
              <>
                <button className="btn ghost small" onClick={() => { setSelecting(!selecting); setSel(new Set()); }} data-testid="select-toggle">{selecting ? t('select_done') : t('select_cards')}</button>
              </>
            )}
          </div>

          {cards.length > 0 && (
            <div className="search-bar">
              <span className="search-ic" aria-hidden><IconSearch size={16} /></span>
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={tv11(userLanguage, 'search_placeholder')}
                aria-label={tv11(userLanguage, 'search_placeholder')}
                data-testid="history-search"
              />
              {filter !== 'all' && (
                <button className="btn tiny ghost" onClick={() => setFilter('all')} data-testid="dash-reset">
                  {tv11(userLanguage, 'dash_all')}
                </button>
              )}
            </div>
          )}

          {showManual && (
            <form className="panel v11-form" onSubmit={saveManual} data-testid="manual-form">
              {manualError && <p role="alert">{manualError}</p>}
              <div className="v11-form-grid">
                <label className="v11-field">
                  <span className="small muted">{tv11(userLanguage, 'manual_title')}</span>
                  <input type="text" value={mTitle} onChange={(e) => { setMTitle(e.target.value); setManualError(''); }} placeholder={tv11(userLanguage, 'manual_title')} data-testid="manual-title" />
                </label>
                <label className="v11-field">
                  <span className="small muted">{tv11(userLanguage, 'manual_sender')}</span>
                  <input type="text" value={mSender} onChange={(e) => setMSender(e.target.value)} placeholder={tv11(userLanguage, 'manual_sender')} data-testid="manual-sender" />
                </label>
                <label className="v11-field">
                  <span className="small muted">{t('doc_type')}</span>
                  <select value={mType} onChange={(e) => setMType(e.target.value as DocType)} data-testid="manual-type">
                    {DOC_TYPES.map((dt) => <option key={dt} value={dt}>{typeLabelUi(dt, userLanguage)}</option>)}
                  </select>
                </label>
                <label className="v11-field">
                  <span className="small muted">{t('deadline')}</span>
                  <input type="date" value={mDeadline} onChange={(e) => setMDeadline(e.target.value)} data-testid="manual-deadline" />
                </label>
                <label className="v11-field">
                  <span className="small muted">{t('money')}</span>
                  <div className="inline-pair">
                    <input type="text" inputMode="decimal" value={mAmount} onChange={(e) => setMAmount(e.target.value)} placeholder="85.00" data-testid="manual-amount" />
                    <input type="text" maxLength={3} value={mCurrency} onChange={(e) => setMCurrency(e.target.value.toUpperCase())} style={{ width: 68 }} aria-label={t('money')} />
                  </div>
                </label>
                <label className="v11-field">
                  <span className="small muted">{tv11(userLanguage, 'status_label')}</span>
                  <select value={mStatus} onChange={(e) => setMStatus(e.target.value as CardStatus)} data-testid="manual-status">
                    {CARD_STATUSES.map((st) => <option key={st} value={st}>{statusLabel(st, userLanguage)}</option>)}
                  </select>
                </label>
              </div>
              <label className="v11-field" style={{ marginTop: 8 }}>
                <span className="small muted">{t('reference')}</span>
                <input type="text" value={mRef} onChange={(e) => setMRef(e.target.value)} placeholder={t('reference')} />
              </label>
              <label className="v11-field" style={{ marginTop: 8 }}>
                <span className="small muted">{tv11(userLanguage, 'manual_notes')}</span>
                <input type="text" value={mNotes} onChange={(e) => setMNotes(e.target.value)} placeholder={tv11(userLanguage, 'manual_notes')} />
              </label>
              <div className="row-btns" style={{ marginTop: 12 }}>
                <button type="submit" className="btn small primary" disabled={manualPending} data-testid="manual-save">{tv11(userLanguage, 'manual_save')}</button>
                <button type="button" className="btn small ghost" onClick={() => { setShowManual(false); setManualError(''); }} disabled={manualPending} data-testid="manual-cancel">{t('cancel')}</button>
              </div>
            </form>
          )}

          {cards.length === 0 && !showManual && (
            <div className="empty"><span className="empty-ic" aria-hidden><IconStack size={28} /></span>{t('no_saved')}</div>
          )}

          {cards.length > 0 && visible.length === 0 && (
            <div className="empty" data-testid="no-matches">{tv11(userLanguage, 'no_matches')}</div>
          )}

          {(() => {
            const sections: [string, string, SavedCard[]][] = [
              ['overdue', t('overdue'), g.overdue],
              ['upcoming', t('coming_up'), g.upcoming],
              ['none', t('no_deadline_found'), g.none],
              ['done', tv11(userLanguage, 'done_section'), g.done],
            ];
            return sections.filter(([, , list]) => list.length > 0).map(([key, title, list]) => (
              <section key={key} className={`hist-group ${key}`} data-testid={`hist-${key}`}>
                {(key !== 'upcoming' || g.overdue.length > 0 || g.none.length > 0 || g.done.length > 0) && (
                  <h3 className="hist-head">{title} <span className="hist-count">{list.length}</span></h3>
                )}
                <ul className="hist-list">
                  {list.map((s) => {
                    const c = s.card;
                    const dt = c.docType.value ?? 'unknown';
                    const st = cardStatus(c);
                    const done = isCardDone(c);
                    const iso = actionDate(c);
                    const d = iso ? daysUntil(iso) : null;
                    const heading = c.title || typeLabelUi(dt, userLanguage);
                    return (
                      <li key={s.id} className="hist-item" data-testid="history-item">
                        {selecting && <input type="checkbox" className="hist-check" checked={sel.has(s.id)} onChange={() => toggle(s.id)} aria-label={heading} data-testid="select-card" />}
                        <button className="hist-open" onClick={() => onOpen(s)}>
                          {s.thumbnail ? <img src={s.thumbnail} alt="" /> : null}
                          <div className="hist-body">
                            <div className="hist-title-row">
                              <span className="hist-type">{heading}</span>
                              <span className={`status-badge st-${st}`} data-testid="card-status-badge">{statusLabel(st, userLanguage)}</span>
                            </div>
                            {c.sender && <div className="small muted">{c.sender}</div>}
                            <div className="hist-meta">
                              <span className="hist-line">
                                <IconCalendar size={15} />
                                {iso ? (
                                  <>
                                    {iso === c.followUpIso ? tv11(userLanguage, 'followup_set', { date: formatDateShort(iso, userLanguage) }) : formatDateShort(iso, userLanguage)}{' '}
                                    {!done && <span className={`days ${countdown(d!, t).cls}`}>{countdown(d!, t).txt}</span>}
                                  </>
                                ) : (
                                  <span className="muted">{t('no_deadline_found')}</span>
                                )}
                              </span>
                              <span className="hist-line"><IconCoins size={15} />{c.amount.value ? formatAmount(c.amount.value, userLanguage) : <span className="muted">{t('no_amount')}</span>}</span>
                            </div>
                            <div className="small muted">{t('saved_on', { date: formatDateShort(new Date(s.createdAt - new Date(s.createdAt).getTimezoneOffset() * 60000).toISOString().slice(0, 10), userLanguage) })}</div>
                          </div>
                        </button>
                        {confirm === s.id ? (
                          <div className="hist-confirm">
                            <button className="btn tiny danger" onClick={() => handleDelete(s.id)} data-testid="confirm-delete">{t('delete')}</button>
                            <button className="btn tiny ghost" onClick={() => setConfirm(null)}>{t('keep')}</button>
                          </div>
                        ) : (
                          <button className="btn tiny ghost del" onClick={() => setConfirm(s.id)} aria-label={t('delete_card')} data-testid="delete-btn"><IconTrash /></button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </section>
            ));
          })()}
        </>
      )}

      {wall && <Paywall onClose={() => setWall(false)} />}
    </div>
  );
}
