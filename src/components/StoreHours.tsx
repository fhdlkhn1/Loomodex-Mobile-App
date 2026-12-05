import React, { useMemo, useState } from 'react';
import { View, Text, Pressable } from 'react-native';
import { LMX, sans } from '../theme';
import { Icon } from '../Icon';
import { t } from '../i18n';
import { useQuery } from '@tanstack/react-query';
import { OfferStore, StoreClosure, storesApi } from '../api/products';
import {
  DAY_KEYS, DAY_NAMES_FR, daySlots, isDayClosed, isOpenNow, storeNow, upcomingClosures, ymdDow, ymdShown,
} from '../storeHours';

/**
 * Store business hours + the appointment date / time pickers (fix-list 25). Same rule as the
 * server (lmx_store_is_open_at): closed days and exceptional closures cannot be picked, and the
 * time list only offers the store's 30-minute slots for the chosen day — no free typing.
 */

type Hours = OfferStore['hours'];

const MONTHS_FR = ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'];
const DAY_INITIALS_FR = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];
const pad = (n: number) => String(n).padStart(2, '0');

// ── Hours card ──────────────────────────────────────────────────

/**
 * Weekly table (Monday → Sunday, today highlighted), "Open now / Closed now", second slot,
 * closed days greyed, upcoming exceptional closures. Falls back to the free-text hours.
 * collapsible: starts folded to one line (status + today's hours), tap to show the week.
 */
export function StoreHoursCard({ hours, closures, openingHours, collapsible = false, initiallyOpen = false, style }: {
  hours?: Hours; closures?: StoreClosure[]; openingHours?: string; collapsible?: boolean; initiallyOpen?: boolean; style?: any;
}) {
  const [open, setOpen] = useState(!collapsible || initiallyOpen);
  const now = storeNow();
  const openNow = isOpenNow(hours, closures);
  const upcoming = upcomingClosures(closures);
  if (!hours && !openingHours && !upcoming.length) return null;

  const fmtDay = (k: typeof DAY_KEYS[number]) => {
    const d = hours?.[k];
    if (!d || d.closed || !d.slots?.length) return null;
    return d.slots.map(([o, c]) => `${o} – ${c}`).join('  ·  ');
  };
  const todayText = hours ? (fmtDay(DAY_KEYS[now.dow]) ?? t('Fermé')) : '';

  const header = (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <Icon name="storefront" size={15} color={LMX.brand} />
      <Text style={{ flex: 1, fontSize: 13.5, fontFamily: sans(700), color: LMX.ink }}>{t("Horaires d'ouverture")}</Text>
      {openNow !== null && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, backgroundColor: openNow ? LMX.emeraldSoft : '#FEE2E2' }}>
          <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: openNow ? LMX.emerald : LMX.rose }} />
          <Text style={{ fontSize: 10.5, fontFamily: sans(700), color: openNow ? '#047857' : '#B91C1C' }}>{openNow ? t('Ouvert maintenant') : t('Fermé maintenant')}</Text>
        </View>
      )}
      {collapsible && <Icon name={open ? 'chevU' : 'chevD'} size={14} color={LMX.ink50} />}
    </View>
  );

  return (
    <View style={[{ backgroundColor: LMX.surface, borderRadius: LMX.r.lg, borderWidth: 1, borderColor: LMX.border, padding: 12, gap: 8 }, style]}>
      {collapsible
        ? <Pressable onPress={() => setOpen(o => !o)} accessibilityRole="button" accessibilityLabel={open ? t('Masquer les horaires') : t('Afficher les horaires')}>{header}</Pressable>
        : header}
      {collapsible && !open && !!todayText && (
        <Pressable onPress={() => setOpen(true)}>
          <Text style={{ fontSize: 12, color: LMX.ink70 }}>{t("Aujourd'hui")} : {todayText}</Text>
        </Pressable>
      )}
      {open && (
        <>
          {hours ? (
            <View style={{ borderRadius: 10, overflow: 'hidden', borderWidth: 1, borderColor: LMX.hairline }}>
              {DAY_KEYS.map((k, i) => {
                const txt = fmtDay(k);
                const today = i === now.dow;
                return (
                  <View key={k} style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10, paddingVertical: 7, backgroundColor: today ? LMX.brandSoft : i % 2 ? LMX.surfaceMuted : LMX.surface }}>
                    <Text style={{ width: 96, fontSize: 12.5, fontFamily: sans(today ? 700 : 500), color: txt ? LMX.ink : LMX.ink30 }}>
                      {t(DAY_NAMES_FR[i])}{today ? ' •' : ''}
                    </Text>
                    <Text style={{ flex: 1, textAlign: 'right', fontSize: 12.5, fontFamily: sans(today ? 700 : 500), color: txt ? (today ? LMX.brandDeep : LMX.ink70) : LMX.ink30 }}>
                      {txt ?? t('Fermé')}
                    </Text>
                  </View>
                );
              })}
            </View>
          ) : !!openingHours && (
            <Text style={{ fontSize: 12.5, color: LMX.ink70, lineHeight: 18 }}>{openingHours}</Text>
          )}
          {upcoming.length > 0 && (
            <View style={{ gap: 3 }}>
              <Text style={{ fontSize: 11, color: LMX.ink50, fontFamily: sans(600), textTransform: 'uppercase' }}>{t('Fermetures exceptionnelles')}</Text>
              {upcoming.map(c => (
                <Text key={c.date} style={{ fontSize: 12, color: LMX.rose }}>{t('Fermé le {d}', { d: ymdShown(c.date) })}{c.label ? ` · ${c.label}` : ''}</Text>
              ))}
            </View>
          )}
        </>
      )}
    </View>
  );
}

// ── Date / time pickers ─────────────────────────────────────────

function FieldBox({ label, value, placeholder, active, onPress, disabled }: {
  label: string; value: string; placeholder: string; active: boolean; onPress: () => void; disabled?: boolean;
}) {
  return (
    <View style={{ flex: 1, gap: 6 }}>
      <Text style={{ fontSize: 12, color: LMX.ink70, fontFamily: sans(500) }}>{label}</Text>
      <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={label}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, paddingHorizontal: 12, borderRadius: 12, borderWidth: active ? 1.5 : 1, borderColor: active ? LMX.brand : LMX.border, backgroundColor: disabled ? LMX.surfaceMuted : LMX.surface }}>
        <Text numberOfLines={1} style={{ flex: 1, fontSize: 14, fontFamily: sans(value ? 600 : 400), color: value ? LMX.ink : LMX.ink30 }}>{value || placeholder}</Text>
        <Icon name={active ? 'chevU' : 'chevD'} size={14} color={LMX.ink50} />
      </Pressable>
    </View>
  );
}

/** Month calendar: past days, closed week days and exceptional closures are disabled. */
function MonthCalendar({ hours, closures, value, onPick, maxMonths = 6 }: {
  hours?: Hours; closures?: StoreClosure[]; value: string; onPick: (ymd: string) => void; maxMonths?: number;
}) {
  const today = storeNow().ymd;
  const [ty, tm] = today.split('-').map(Number);
  const init = value ? value.split('-').map(Number) : [ty, tm];
  const [ym, setYm] = useState<{ y: number; m: number }>({ y: init[0], m: init[1] });
  const monthIndex = (ym.y - ty) * 12 + (ym.m - tm);
  const canPrev = monthIndex > 0;
  const canNext = monthIndex < maxMonths - 1;
  const shift = (d: number) => setYm(p => { const n = p.m - 1 + d; return { y: p.y + Math.floor(n / 12), m: ((n % 12) + 12) % 12 + 1 }; });

  const cells = useMemo(() => {
    const first = `${ym.y}-${pad(ym.m)}-01`;
    const lead = ymdDow(first);
    const days = new Date(Date.UTC(ym.y, ym.m, 0)).getUTCDate();
    const out: (string | null)[] = Array(lead).fill(null);
    for (let d = 1; d <= days; d++) out.push(`${ym.y}-${pad(ym.m)}-${pad(d)}`);
    while (out.length % 7) out.push(null);
    return out;
  }, [ym]);

  return (
    <View style={{ backgroundColor: LMX.surface, borderRadius: 14, borderWidth: 1, borderColor: LMX.border, padding: 10, gap: 6 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <Pressable onPress={() => canPrev && shift(-1)} hitSlop={8} accessibilityLabel={t('Mois précédent')} style={{ padding: 6, opacity: canPrev ? 1 : 0.25 }}>
          <Icon name="chevL" size={16} color={LMX.ink} />
        </Pressable>
        <Text style={{ flex: 1, textAlign: 'center', fontSize: 14, fontFamily: sans(700), color: LMX.ink }}>{t(MONTHS_FR[ym.m - 1])} {ym.y}</Text>
        <Pressable onPress={() => canNext && shift(1)} hitSlop={8} accessibilityLabel={t('Mois suivant')} style={{ padding: 6, opacity: canNext ? 1 : 0.25 }}>
          <Icon name="chevR" size={16} color={LMX.ink} />
        </Pressable>
      </View>
      <View style={{ flexDirection: 'row' }}>
        {DAY_INITIALS_FR.map(d => (
          <Text key={d} style={{ flex: 1, textAlign: 'center', fontSize: 10.5, fontFamily: sans(600), color: LMX.ink50 }}>{t(d)}</Text>
        ))}
      </View>
      {Array.from({ length: cells.length / 7 }, (_, r) => (
        <View key={r} style={{ flexDirection: 'row' }}>
          {cells.slice(r * 7, r * 7 + 7).map((ymd, i) => {
            if (!ymd) return <View key={i} style={{ flex: 1, height: 38 }} />;
            const disabled = ymd < today || isDayClosed(hours, closures, ymd) || daySlots(hours, closures, ymd).length === 0;
            const sel = ymd === value;
            const isToday = ymd === today;
            return (
              <Pressable key={i} disabled={disabled} onPress={() => onPick(ymd)} style={{ flex: 1, height: 38, alignItems: 'center', justifyContent: 'center' }}
                accessibilityRole="button" accessibilityState={{ disabled, selected: sel }} accessibilityLabel={ymdShown(ymd)}>
                <View style={{ width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: sel ? LMX.brand : 'transparent', borderWidth: isToday && !sel ? 1 : 0, borderColor: LMX.brand }}>
                  <Text style={{ fontSize: 13, fontFamily: sans(sel ? 700 : 500), color: sel ? '#fff' : disabled ? LMX.ink30 : LMX.ink, textDecorationLine: disabled && ymd >= today ? 'line-through' : 'none' }}>
                    {Number(ymd.slice(8))}
                  </Text>
                </View>
              </Pressable>
            );
          })}
        </View>
      ))}
      <Text style={{ fontSize: 10.5, color: LMX.ink50 }}>{t('Les jours barrés sont fermés.')}</Text>
    </View>
  );
}

/** Grid of the 30-minute slots of the chosen day. */
function SlotGrid({ slots, value, onPick, optional }: { slots: string[]; value: string; onPick: (v: string) => void; optional?: boolean }) {
  return (
    <View style={{ backgroundColor: LMX.surface, borderRadius: 14, borderWidth: 1, borderColor: LMX.border, padding: 10, gap: 8 }}>
      {slots.length === 0 ? (
        <Text style={{ fontSize: 12.5, color: LMX.ink50 }}>{t('Aucun créneau disponible ce jour-là.')}</Text>
      ) : (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {optional && (
            <Pressable onPress={() => onPick('')} style={{ paddingHorizontal: 10, paddingVertical: 8, borderRadius: 10, borderWidth: 1, borderColor: value === '' ? LMX.brand : LMX.border, backgroundColor: value === '' ? LMX.brandSoft : LMX.surface }}>
              <Text style={{ fontSize: 12.5, fontFamily: sans(600), color: value === '' ? LMX.brandDeep : LMX.ink70 }}>{t('Peu importe')}</Text>
            </Pressable>
          )}
          {slots.map(s => {
            const on = s === value;
            return (
              <Pressable key={s} onPress={() => onPick(s)} style={{ width: '22.6%', alignItems: 'center', paddingVertical: 8, borderRadius: 10, borderWidth: 1, borderColor: on ? LMX.brand : LMX.border, backgroundColor: on ? LMX.brand : LMX.surface }}>
                <Text style={{ fontSize: 13, fontFamily: sans(on ? 700 : 500), color: on ? '#fff' : LMX.ink }}>{s}</Text>
              </Pressable>
            );
          })}
        </View>
      )}
    </View>
  );
}

/**
 * Date (calendar) + time (store slots) side by side; the picker opens below the two fields.
 * date = 'YYYY-MM-DD', time = 'HH:MM' ('' = not chosen). timeOptional adds "Any time".
 */
export function AppointmentDateTimePicker({ hours, closures, date, time, onChange, timeOptional = false, dateLabel, timeLabel }: {
  hours?: Hours; closures?: StoreClosure[]; date: string; time: string; onChange: (date: string, time: string) => void;
  timeOptional?: boolean; dateLabel?: string; timeLabel?: string;
}) {
  const [panel, setPanel] = useState<'date' | 'time' | null>(null);
  const slots = useMemo(() => (date ? daySlots(hours, closures, date) : []), [hours, closures, date]);
  const dayName = date ? t(DAY_NAMES_FR[ymdDow(date)]) : '';
  return (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <FieldBox label={dateLabel ?? t('Date')} value={date ? `${dayName.slice(0, 3)}. ${ymdShown(date)}` : ''} placeholder={t('Choisir une date')}
          active={panel === 'date'} onPress={() => setPanel(p => (p === 'date' ? null : 'date'))} />
        <FieldBox label={timeLabel ?? t('Heure')} value={time || (date && timeOptional ? t('Peu importe') : '')} placeholder={t('Choisir une heure')}
          active={panel === 'time'} onPress={() => setPanel(p => (p === 'time' ? null : 'time'))} />
      </View>
      {panel === 'date' && (
        <MonthCalendar hours={hours} closures={closures} value={date} onPick={d => {
          // Keep the time only when the new day still offers it.
          const keep = time && daySlots(hours, closures, d).includes(time) ? time : '';
          onChange(d, keep);
          setPanel('time');
        }} />
      )}
      {panel === 'time' && (
        date
          ? <SlotGrid slots={slots} value={time} optional={timeOptional} onPick={v => { onChange(date, v); setPanel(null); }} />
          : (
            <Pressable onPress={() => setPanel('date')} style={{ padding: 12, borderRadius: 12, backgroundColor: LMX.brandSoft }}>
              <Text style={{ fontSize: 12.5, color: LMX.brandDeep, fontFamily: sans(600) }}>{t("Choisissez d'abord une date.")}</Text>
            </Pressable>
          )
      )}
    </View>
  );
}

/** Collapsible hours card for a product's store (loads the store; nothing shown until it is known). */
export function ProductStoreHours({ storeId, style }: { storeId: number; style?: any }) {
  const { data: store } = useQuery({ queryKey: ['offer-store', storeId], queryFn: () => storesApi.get(storeId), enabled: !!storeId, staleTime: 5 * 60 * 1000 });
  if (!store) return null;
  return <StoreHoursCard hours={store.hours} closures={store.closures} openingHours={store.opening_hours} collapsible style={style} />;
}
