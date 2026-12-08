import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, Pressable, TextInput, Alert, ActivityIndicator, Image } from 'react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as ImagePicker from 'expo-image-picker';
import { LMX, sans, mono, gnf } from '../theme';
import { Icon } from '../Icon';
import { Screen, Button } from '../components';
import { Sheet } from '../components/StaffKit';
import { ErrorState } from '../components/StateViews';
import { notifyInputFocus } from '../hooks/useKeyboardScroll';
import { friendlyError } from '../api/client';
import { repApi, RepProduct, RepProductFields, RepLocalImage } from '../api/rep';
import { t } from '../i18n';
import { RoleHeader, Chip, Centered, inputStyle, card } from './rep';

/**
 * Store representative product editor — create a product or edit one of his stores' products
 * (same fields as the website side panel "Add or edit a product" on /representative-dashboard/,
 * endpoint POST /rep/products[/id] in plugin stores/rep.php). Route params:
 *   { productId, storeId }  edit
 *   { storeId? }            create (store picked in the form when the rep has several)
 */

/** A photo of the editor: an existing attachment (id + url) or a newly picked local file. */
type Img = { key: string; id?: number; url?: string; local?: RepLocalImage };

const CURRENCIES = ['USD', 'EUR', 'CNY', 'GNF'];
/** French labels of the plugin's sales units (LMX_SALES_UNITS); unknown units keep the API label. */
const UNIT_LABEL: Record<string, string> = { piece: 'Pièce', set: 'Lot', carton: 'Carton' };
const MAX_IMAGES = 12;

/** Main image first, then existing attachments, then new files — the order the server stores them in. */
const normalize = (list: Img[]): Img[] => (list.length < 2 ? list : [list[0], ...list.slice(1).filter(i => i.id), ...list.slice(1).filter(i => !i.id)]);

/** WooCommerce HTML description → plain text for the multi-line input. */
function htmlToText(html?: string): string {
  if (!html) return '';
  return html
    .replace(/\r/g, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<li[^>]*>/gi, '• ')
    .replace(/<\/(p|li|div|h[1-6]|ul|ol)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#0?39;|&#x27;|&rsquo;/g, "'")
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Plain text back to simple HTML: one paragraph per line, "• " / "- " lines become a bullet list. */
function textToHtml(text: string): string {
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const out: string[] = [];
  let list: string[] = [];
  const flush = () => { if (list.length) { out.push(`<ul>${list.map(l => `<li>${esc(l)}</li>`).join('')}</ul>`); list = []; } };
  text.split('\n').map(l => l.trim()).forEach(l => {
    const m = l.match(/^[•\-*]\s+(.*)$/);
    if (m) { list.push(m[1]); return; }
    flush();
    if (l) out.push(`<p>${esc(l)}</p>`);
  });
  flush();
  return out.join('');
}

const variantsToText = (v?: RepProduct['variants']) => (v ?? []).map(x => `${x.name}: ${x.values.join(', ')}`).join('\n');
const decimal = (v: string) => v.replace(',', '.').replace(/[^\d.]/g, '');
const isDecimal = (v: string) => v === '' || /^\d+(\.\d+)?$/.test(v);

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <View style={{ ...card, gap: 10 }}>
      <View style={{ gap: 2 }}>
        <Text style={{ fontSize: 14, fontFamily: sans(700), color: LMX.ink }}>{title}</Text>
        {!!hint && <Text style={{ fontSize: 11.5, color: LMX.ink50, lineHeight: 16 }}>{hint}</Text>}
      </View>
      {children}
    </View>
  );
}

function Field({ label, error, children, flex }: { label: string; error?: string; children: React.ReactNode; flex?: number }) {
  return (
    <View style={{ gap: 5, flex }}>
      <Text style={{ fontSize: 12, color: LMX.ink70, fontFamily: sans(500) }}>{label}</Text>
      {children}
      {!!error && <Text style={{ fontSize: 11.5, color: LMX.rose }}>{error}</Text>}
    </View>
  );
}

function Input(props: React.ComponentProps<typeof TextInput> & { invalid?: boolean; lines?: number }) {
  const { invalid, lines, style, ...rest } = props;
  const multi = !!lines && lines > 1;
  return (
    <TextInput
      placeholderTextColor={LMX.ink30}
      onFocus={notifyInputFocus}
      multiline={multi}
      {...rest}
      style={[inputStyle, multi && { minHeight: 20 * lines! + 20, paddingVertical: 10, textAlignVertical: 'top' }, invalid && { borderColor: LMX.rose }, style]}
    />
  );
}

export function ScreenRepProduct() {
  const nav = useNavigation<any>();
  const qc = useQueryClient();
  const params = useRoute<any>().params ?? {};
  const productId: number = Number(params.productId) || 0;
  const isNew = !productId;

  const me = useQuery({ queryKey: ['rep-me'], queryFn: repApi.me });
  const stores = useMemo(() => me.data?.stores ?? [], [me.data]);
  const paramStore: number = Number(params.storeId) || 0;
  // Product being edited: read from its store's product list (same cache as "Mes produits").
  const products = useQuery({ queryKey: ['rep-products', paramStore], queryFn: () => repApi.products(paramStore || undefined), enabled: !isNew });
  const product = useMemo(() => products.data?.products.find(p => p.id === productId) ?? null, [products.data, productId]);

  // ── Form state ──
  const [ready, setReady] = useState(false);
  const [storeId, setStoreId] = useState(0);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [specs, setSpecs] = useState('');
  const [categories, setCategories] = useState<number[]>([]);
  const [images, setImages] = useState<Img[]>([]);
  const [price, setPrice] = useState('');
  const [salesUnit, setSalesUnit] = useState('piece');
  const [unitPieces, setUnitPieces] = useState('');
  const [minQty, setMinQty] = useState('');
  const [variants, setVariants] = useState('');
  const [inStock, setInStock] = useState(true);
  const [availability, setAvailability] = useState('');
  const [sourcingDays, setSourcingDays] = useState('');
  const [weight, setWeight] = useState('');
  const [dims, setDims] = useState({ length: '', width: '', height: '' });
  const [purchaseCost, setPurchaseCost] = useState('');
  const [purchaseCurrency, setPurchaseCurrency] = useState('USD');
  const initial = useRef({ description: '', specs: '', variants: '' });

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState<null | 'draft' | 'publish'>(null);
  const [catOpen, setCatOpen] = useState(false);
  const [catQuery, setCatQuery] = useState('');
  const [photoSheet, setPhotoSheet] = useState(false);
  const dirty = useRef(false);
  const leaving = useRef(false);
  const touch = <T,>(set: (v: T) => void) => (v: T) => { dirty.current = true; set(v); };

  // Fill the form once (new product: as soon as the stores are known; edit: once the product is loaded).
  useEffect(() => {
    if (ready) return;
    if (isNew) {
      if (!me.data) return;
      const ids = stores.map(s => s.id);
      setStoreId(ids.includes(paramStore) ? paramStore : ids.length === 1 ? ids[0] : 0);
      setReady(true);
      return;
    }
    if (!product) return;
    const p = product;
    setStoreId(p.store_id);
    setName(p.name);
    const d = htmlToText(p.description), s = htmlToText(p.specs), v = variantsToText(p.variants);
    setDescription(d); setSpecs(s); setVariants(v);
    initial.current = { description: d, specs: s, variants: v };
    setCategories(p.categories ?? []);
    setImages(p.images.filter(i => !!i.url).map(i => ({ key: `id-${i.id}`, id: i.id, url: i.url as string })));
    setPrice(Number(p.price) > 0 ? String(Math.round(Number(p.price))) : '');
    setSalesUnit(p.sales_unit || 'piece');
    setUnitPieces(p.unit_pieces ? String(p.unit_pieces) : '');
    setMinQty(p.min_qty && p.min_qty > 1 ? String(p.min_qty) : '');
    setInStock(p.status !== 'unavailable');
    setAvailability(p.availability ?? '');
    setSourcingDays(p.sourcing_days ?? '');
    setWeight(p.weight ?? '');
    setDims({ length: p.length ?? '', width: p.width ?? '', height: p.height ?? '' });
    setPurchaseCost(p.purchase_cost ?? '');
    setPurchaseCurrency(p.purchase_currency || 'USD');
    setReady(true);
  }, [ready, isNew, me.data, stores, paramStore, product]);

  // Unsaved changes: confirm before leaving.
  useEffect(() => nav.addListener('beforeRemove', (e: any) => {
    if (leaving.current || !dirty.current) return;
    e.preventDefault();
    Alert.alert(t('Modifications non enregistrées'), t('Quitter sans enregistrer vos modifications ?'), [
      { text: t('Rester'), style: 'cancel' },
      { text: t('Quitter'), style: 'destructive', onPress: () => { leaving.current = true; nav.dispatch(e.data.action); } },
    ]);
  }), [nav]);

  // ── Categories ──
  const allCats = useMemo(() => me.data?.categories ?? [], [me.data]);
  const catLabel = useMemo(() => {
    const byId = Object.fromEntries(allCats.map(c => [c.id, c]));
    const label = (id: number, depth = 0): string => {
      const c = byId[id];
      if (!c) return '';
      return c.parent && byId[c.parent] && depth < 4 ? `${label(c.parent, depth + 1)} › ${c.name}` : c.name;
    };
    return Object.fromEntries(allCats.map(c => [c.id, label(c.id)])) as Record<number, string>;
  }, [allCats]);
  const catList = useMemo(() => {
    const q = catQuery.trim().toLowerCase();
    return allCats
      .filter(c => c.name.toLowerCase() !== 'uncategorized' || categories.includes(c.id))
      .filter(c => !q || (catLabel[c.id] || '').toLowerCase().includes(q) || categories.includes(c.id))
      .sort((a, b) => (catLabel[a.id] || '').localeCompare(catLabel[b.id] || ''));
  }, [allCats, catQuery, catLabel, categories]);
  const toggleCat = (id: number) => { dirty.current = true; setCategories(cs => (cs.includes(id) ? cs.filter(x => x !== id) : [...cs, id])); };

  // ── Photos ──
  const pickPhotos = async (source: 'library' | 'camera') => {
    setPhotoSheet(false);
    // Let the sheet finish closing first: iOS won't present the picker over a dismissing modal.
    await new Promise(r => setTimeout(r, 350));
    const room = MAX_IMAGES - images.length;
    if (room <= 0) { Alert.alert(t('Photos'), t('{n} photos maximum par produit.', { n: MAX_IMAGES })); return; }
    const perm = source === 'camera' ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert(t('Autorisation requise'), source === 'camera'
        ? t("Autorisez l'accès à l'appareil photo dans les réglages pour prendre une photo.")
        : t("Autorisez l'accès à vos photos dans les réglages pour choisir une photo."));
      return;
    }
    const res = source === 'camera'
      ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.7 })
      : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.7, allowsMultipleSelection: true, selectionLimit: room });
    if (res.canceled || !res.assets?.length) return;
    const added: Img[] = res.assets.slice(0, room).map((a, i) => {
      const mt = (a.mimeType || '').toLowerCase();
      const type = mt === 'image/png' || mt === 'image/webp' ? mt : 'image/jpeg';
      const ext = type === 'image/png' ? 'png' : type === 'image/webp' ? 'webp' : 'jpg';
      const base = (a.fileName || `photo-${Date.now()}-${i}`).replace(/\.[^.]+$/, '');
      return { key: `new-${Date.now()}-${i}`, url: a.uri, local: { uri: a.uri, name: `${base}.${ext}`, type } };
    });
    dirty.current = true;
    setImages(list => normalize([...list, ...added]));
    setErrors(e => ({ ...e, images: '' }));
  };
  const makeMain = (key: string) => { dirty.current = true; setImages(list => normalize([...list.filter(i => i.key === key), ...list.filter(i => i.key !== key)])); };
  const removeImg = (key: string) => { dirty.current = true; setImages(list => normalize(list.filter(i => i.key !== key))); };

  // ── Validation + save ──
  const validate = (publish: boolean): Record<string, string> => {
    const e: Record<string, string> = {};
    if (!name.trim()) e.name = t('Le nom du produit est obligatoire.');
    if (!storeId) e.store = t('Choisissez la boutique.');
    if (price && !(Number(price) > 0)) e.price = t('Entrez un prix supérieur à zéro, ou laissez vide pour « Prix sur demande ».');
    if (minQty && !(Number(minQty) >= 1)) e.min_qty = t('La quantité minimum doit être au moins 1.');
    const badLine = variants.split('\n').map(l => l.trim()).filter(Boolean).find(l => { const [n, v] = l.split(':'); return !n?.trim() || !v?.trim(); });
    if (badLine) e.variants = t('Ligne invalide : « {l} ». Format : nom, deux-points, puis les valeurs séparées par des virgules.', { l: badLine });
    if (![weight, dims.length, dims.width, dims.height].every(isDecimal)) e.dims = t('Utilisez des nombres (ex. 1.5).');
    if (!isDecimal(purchaseCost)) e.purchase_cost = t('Utilisez des nombres (ex. 1.5).');
    if (publish && allCats.length > 0 && categories.length === 0) e.categories = t('Choisissez au moins une catégorie pour publier.');
    return e;
  };

  const save = async (publish: boolean, confirmed = false) => {
    if (!publish && !confirmed && !isNew && product && product.status !== 'draft') {
      Alert.alert(t('Repasser en brouillon ?'), t("Le produit ne sera plus visible par les clients jusqu'à sa publication."), [
        { text: t('Annuler'), style: 'cancel' },
        { text: t('Brouillon'), onPress: () => save(false, true) },
      ]);
      return;
    }
    const e = validate(publish);
    setErrors(e);
    if (Object.values(e).some(Boolean)) {
      Alert.alert(t('Vérifiez le formulaire'), Object.values(e).filter(Boolean).join('\n'));
      return;
    }
    if (publish && images.length === 0 && !confirmed) {
      Alert.alert(t('Aucune photo'), t('Les produits avec photo se vendent beaucoup mieux. Publier quand même ?'), [
        { text: t('Ajouter une photo'), style: 'cancel', onPress: () => setPhotoSheet(true) },
        { text: t('Publier'), onPress: () => save(true, true) },
      ]);
      return;
    }

    const fields: RepProductFields = {
      store_id: storeId,
      name: name.trim(),
      status: publish ? (inStock ? 'published' : 'unavailable') : 'draft',
      categories: categories.join(','),
      price,
      sales_unit: salesUnit,
      unit_pieces: unitPieces,
      min_qty: minQty,
      availability: availability.trim(),
      sourcing_days: sourcingDays.trim(),
      weight, length: dims.length, width: dims.width, height: dims.height,
      purchase_cost: purchaseCost,
      purchase_currency: purchaseCurrency,
      image_ids: images.filter(i => i.id).map(i => i.id).join(','),
    };
    // HTML fields and variants are only sent when changed, so formatting made on the website is kept.
    if (isNew || description.trim() !== initial.current.description) fields.description = textToHtml(description);
    if (isNew || specs.trim() !== initial.current.specs) fields.specs = textToHtml(specs);
    if (isNew || variants.trim() !== initial.current.variants) fields.variants = variants.split('\n').map(l => l.trim()).filter(Boolean).join('\n');
    const main = images[0]?.local ?? null;
    const files = images.slice(main ? 1 : 0).filter(i => i.local).map(i => i.local!);

    setSaving(publish ? 'publish' : 'draft');
    try {
      const r = await repApi.saveProduct(productId, fields, main, files);
      await qc.invalidateQueries({ queryKey: ['rep-products'] });
      leaving.current = true;
      nav.goBack();
      const sent = images.filter(i => i.local).length;
      const got = r?.product?.images?.length ?? 0;
      const lost = sent > 0 && got < images.length;
      Alert.alert(
        publish ? (inStock ? t('Produit publié') : t('Produit enregistré (indisponible)')) : t('Brouillon enregistré'),
        lost ? t('Certaines photos n’ont pas pu être envoyées (JPG, PNG ou WebP, 8 Mo maximum).') : publish ? t('Le produit est visible par les clients.') : t("Le produit n'est pas visible par les clients."),
      );
    } catch (err) {
      Alert.alert(t('Erreur'), friendlyError(err));
    } finally { setSaving(null); }
  };

  // ── Render ──
  const title = isNew ? t('Nouveau produit') : t('Modifier le produit');
  const loadError = me.error || (!isNew && products.error);
  if (!ready) {
    return (
      <Screen>
        <RoleHeader kicker={t('Représentant boutique')} title={title} />
        {loadError ? <ErrorState message={friendlyError(loadError)} onRetry={() => { me.refetch(); if (!isNew) products.refetch(); }} />
          : !isNew && products.data && !product ? <Centered><Text style={{ color: LMX.ink50 }}>{t('Produit introuvable.')}</Text></Centered>
          : <Centered><ActivityIndicator color={LMX.brand} /></Centered>}
      </Screen>
    );
  }

  const units = Object.entries(me.data?.units ?? { piece: 'Piece' });
  const storeName = stores.find(s => s.id === storeId)?.name;
  const wasDraft = !isNew && product?.status === 'draft';

  return (
    <Screen footer={
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Button variant="ghost" style={{ flex: 1 }} disabled={!!saving} onPress={() => save(false)}>
          {saving === 'draft' ? t('Enregistrement…') : t('Brouillon')}
        </Button>
        <Button variant="accent" icon={saving ? undefined : 'check'} style={{ flex: 1.6 }} disabled={!!saving} onPress={() => save(true)}>
          {saving === 'publish' ? t('Enregistrement…') : isNew || wasDraft ? t('Publier') : t('Enregistrer')}
        </Button>
      </View>
    }>
      <RoleHeader kicker={storeName || t('Représentant boutique')} title={title} />
      <View style={{ paddingHorizontal: 16, gap: 12 }}>
        {!isNew && product && (
          <Text style={{ fontSize: 12, color: LMX.ink50 }}>
            {t('Statut actuel')} : {t(product.status === 'published' ? 'Publié' : product.status === 'unavailable' ? 'Indisponible' : 'Brouillon')}
          </Text>
        )}

        {/* Product */}
        <Section title={t('Produit')} hint={t('Ce que les clients voient sur la page du produit.')}>
          {stores.length > 1 && (
            <Field label={t('Boutique') + ' *'} error={errors.store}>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                {stores.map(s => <Chip key={s.id} label={s.name} on={storeId === s.id} onPress={() => { touch(setStoreId)(s.id); setErrors(e => ({ ...e, store: '' })); }} />)}
              </View>
            </Field>
          )}
          <Field label={t('Nom du produit') + ' *'} error={errors.name}>
            <Input value={name} onChangeText={v => { touch(setName)(v); if (v.trim()) setErrors(e => ({ ...e, name: '' })); }} placeholder={t('Ex. Climatiseur split 12000 BTU')} invalid={!!errors.name} />
          </Field>
          <Field label={t('Description')}>
            <Input value={description} onChangeText={touch(setDescription)} lines={5} placeholder={t('Présentez le produit, ses avantages, son utilisation…')} />
          </Field>
          <Field label={t('Caractéristiques')}>
            <Input value={specs} onChangeText={touch(setSpecs)} lines={3} placeholder={t('Matière, taille, modèle, compatibilité… (une ligne commençant par « - » devient une puce)')} />
          </Field>
          <Field label={t('Catégories')} error={errors.categories}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {categories.map(id => (
                <Pressable key={id} onPress={() => toggleCat(id)} style={{ flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, backgroundColor: LMX.brandSoft }}>
                  <Text style={{ fontSize: 12, fontFamily: sans(600), color: LMX.brand }}>{catLabel[id] || `#${id}`}</Text>
                  <Icon name="close" size={11} color={LMX.brand} />
                </Pressable>
              ))}
              <Pressable onPress={() => { setCatQuery(''); setCatOpen(true); }} style={{ flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, borderWidth: 1, borderColor: LMX.border, borderStyle: 'dashed' }}>
                <Icon name="plus" size={12} color={LMX.ink70} />
                <Text style={{ fontSize: 12, fontFamily: sans(600), color: LMX.ink70 }}>{categories.length ? t('Modifier') : t('Choisir des catégories')}</Text>
              </Pressable>
            </View>
          </Field>
        </Section>

        {/* Photos */}
        <Section title={t('Photos')} hint={t("La photo principale est affichée en premier partout. JPG, PNG ou WebP, 8 Mo maximum.")}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {images.map((img, i) => (
              <View key={img.key} style={{ width: 96, gap: 4 }}>
                <View>
                  <Image source={{ uri: img.url }} style={{ width: 96, height: 96, borderRadius: 10, backgroundColor: LMX.surfaceAlt, borderWidth: i === 0 ? 2 : 0, borderColor: LMX.brand }} />
                  <Pressable onPress={() => removeImg(img.key)} hitSlop={6} accessibilityLabel={t('Retirer')}
                    style={{ position: 'absolute', top: 4, right: 4, width: 24, height: 24, borderRadius: 12, backgroundColor: 'rgba(11,31,58,0.7)', alignItems: 'center', justifyContent: 'center' }}>
                    <Icon name="close" size={12} color="#fff" />
                  </Pressable>
                  {!!img.local && (
                    <View style={{ position: 'absolute', bottom: 4, left: 4, backgroundColor: LMX.emerald, borderRadius: 6, paddingHorizontal: 5, paddingVertical: 1 }}>
                      <Text style={{ fontSize: 9.5, fontFamily: sans(700), color: '#fff' }}>{t('Nouvelle')}</Text>
                    </View>
                  )}
                </View>
                {i === 0
                  ? <Text style={{ fontSize: 11, fontFamily: sans(700), color: LMX.brand, textAlign: 'center' }}>★ {t('Principale')}</Text>
                  : <Pressable onPress={() => makeMain(img.key)} hitSlop={4}><Text style={{ fontSize: 11, fontFamily: sans(600), color: LMX.ink70, textAlign: 'center' }}>☆ {t('Mettre en principale')}</Text></Pressable>}
              </View>
            ))}
            {images.length < MAX_IMAGES && (
              <Pressable onPress={() => setPhotoSheet(true)} style={{ width: 96, height: 96, borderRadius: 10, borderWidth: 1, borderStyle: 'dashed', borderColor: LMX.border, alignItems: 'center', justifyContent: 'center', gap: 4 }}>
                <Icon name="camera" size={20} color={LMX.ink50} />
                <Text style={{ fontSize: 11, fontFamily: sans(600), color: LMX.ink70 }}>{t('Ajouter')}</Text>
              </Pressable>
            )}
          </View>
        </Section>

        {/* Price and quantities */}
        <Section title={t('Prix et quantités')} hint={t('Laissez le prix vide pour afficher « Prix sur demande ».')}>
          <Field label={t('Prix public ou indicatif (GNF)')} error={errors.price}>
            <Input value={price} onChangeText={v => touch(setPrice)(v.replace(/\D/g, ''))} keyboardType="number-pad" placeholder={t('Prix sur demande')} invalid={!!errors.price}
              style={{ fontFamily: mono(700), fontSize: 16 }} />
            {Number(price) > 0 && <Text style={{ fontSize: 12, color: LMX.ink50 }}>{gnf(Number(price))}</Text>}
          </Field>
          <Field label={t('Unité de vente')}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {units.map(([k, label]) => <Chip key={k} label={UNIT_LABEL[k] ? t(UNIT_LABEL[k]) : label} on={salesUnit === k} onPress={() => touch(setSalesUnit)(k)} />)}
            </View>
          </Field>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Field flex={1} label={t('Pièces par lot / carton')}>
              <Input value={unitPieces} onChangeText={v => touch(setUnitPieces)(v.replace(/\D/g, ''))} keyboardType="number-pad" placeholder="—" />
            </Field>
            <Field flex={1} label={t('Quantité minimum')} error={errors.min_qty}>
              <Input value={minQty} onChangeText={v => touch(setMinQty)(v.replace(/\D/g, ''))} keyboardType="number-pad" placeholder="1" invalid={!!errors.min_qty} />
            </Field>
          </View>
          <Field label={t('Variantes')} error={errors.variants}>
            <Input value={variants} onChangeText={touch(setVariants)} lines={3} autoCapitalize="none" invalid={!!errors.variants}
              placeholder={`${t('Couleur : rouge, bleu')}\n${t('Taille : S, M, L')}`} />
            <Text style={{ fontSize: 11, color: LMX.ink50 }}>{t('Une option par ligne : nom, deux-points, puis les valeurs séparées par des virgules.')}</Text>
          </Field>
        </Section>

        {/* Stock / availability */}
        <Section title={t('Disponibilité')} hint={t('Le stock s’applique à la publication. Un produit indisponible reste visible mais ne peut pas être commandé.')}>
          <View style={{ flexDirection: 'row', gap: 6 }}>
            <Chip label={t('En stock')} on={inStock} onPress={() => touch(setInStock)(true)} />
            <Chip label={t('Indisponible')} on={!inStock} onPress={() => touch(setInStock)(false)} />
          </View>
          <Field label={t('Disponibilité (texte)')}>
            <Input value={availability} onChangeText={touch(setAvailability)} placeholder={t('En stock chez le fournisseur, sur commande…')} />
          </Field>
          <Field label={t("Délai d'approvisionnement estimé")}>
            <Input value={sourcingDays} onChangeText={touch(setSourcingDays)} placeholder={t('ex. 10–15 jours')} />
          </Field>
        </Section>

        {/* Shipping + internal cost */}
        <Section title={t('Expédition et coût interne')} hint={t('Aide le service client à préparer les devis.')}>
          <Field label={t('Poids (kg)')}>
            <Input value={weight} onChangeText={v => touch(setWeight)(decimal(v))} keyboardType="decimal-pad" placeholder="0" />
          </Field>
          <Field label={t('Dimensions L × l × H (cm)')} error={errors.dims}>
            <View style={{ flexDirection: 'row', gap: 6 }}>
              {(['length', 'width', 'height'] as const).map((k, i) => (
                <Input key={k} value={dims[k]} onChangeText={v => { dirty.current = true; setDims(d => ({ ...d, [k]: decimal(v) })); }} keyboardType="decimal-pad"
                  placeholder={[t('L'), t('l'), t('H')][i]} style={{ flex: 1 }} />
              ))}
            </View>
          </Field>
          <Field label={t("Coût d'achat interne")} error={errors.purchase_cost}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Icon name="shield" size={13} color={LMX.ink50} />
              <Text style={{ fontSize: 11, color: LMX.ink50 }}>{t('Jamais affiché aux clients')}</Text>
            </View>
            <Input value={purchaseCost} onChangeText={v => touch(setPurchaseCost)(decimal(v))} keyboardType="decimal-pad" placeholder="0" invalid={!!errors.purchase_cost} />
            <View style={{ flexDirection: 'row', gap: 6 }}>
              {CURRENCIES.map(c => <Chip key={c} label={c} on={purchaseCurrency === c} onPress={() => touch(setPurchaseCurrency)(c)} />)}
            </View>
          </Field>
        </Section>

        <Text style={{ fontSize: 11.5, color: LMX.ink50, lineHeight: 16 }}>
          {t('« Brouillon » enregistre sans rendre le produit visible. « Publier » le met en ligne immédiatement dans la boutique.')}
        </Text>
      </View>

      {/* Category picker */}
      <Sheet visible={catOpen} title={t('Catégories')} subtitle={t('{n} sélectionnée(s)', { n: categories.length })} onClose={() => setCatOpen(false)}
        footer={<Button variant="accent" full onPress={() => { setCatOpen(false); if (categories.length) setErrors(e => ({ ...e, categories: '' })); }}>{t('Terminé')}</Button>}>
        <Input value={catQuery} onChangeText={setCatQuery} placeholder={t('Rechercher une catégorie…')} autoCorrect={false} />
        {catList.length === 0 && <Text style={{ fontSize: 12.5, color: LMX.ink50, paddingVertical: 8 }}>{t('Aucune catégorie trouvée.')}</Text>}
        {catList.map(c => {
          const on = categories.includes(c.id);
          return (
            <Pressable key={c.id} onPress={() => toggleCat(c.id)} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: LMX.hairline }}>
              <View style={{ width: 20, height: 20, borderRadius: 5, borderWidth: 1.5, borderColor: on ? LMX.brand : LMX.ink30, backgroundColor: on ? LMX.brand : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
                {on && <Icon name="check" size={13} color="#fff" />}
              </View>
              <Text style={{ flex: 1, fontSize: 13.5, color: LMX.ink, fontFamily: on ? sans(600) : sans(400) }}>{catLabel[c.id]}</Text>
            </Pressable>
          );
        })}
      </Sheet>

      {/* Photo source */}
      <Sheet visible={photoSheet} title={t('Ajouter des photos')} onClose={() => setPhotoSheet(false)}>
        <Button variant="soft" full icon="image" onPress={() => pickPhotos('library')}>{t('Choisir dans la galerie')}</Button>
        <Button variant="soft" full icon="camera" onPress={() => pickPhotos('camera')}>{t('Prendre une photo')}</Button>
      </Sheet>
    </Screen>
  );
}
