import React, { useEffect, useState } from 'react';
import { View, Text, Image, Pressable, ScrollView, ImageBackground, ActivityIndicator, TextInput, Modal, Animated, Dimensions, RefreshControl, Linking, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useCart } from '../context/CartContext';
import { Image as ExpoImage } from 'expo-image';
import { useNavigation, useRoute } from '@react-navigation/native';
import { LinearGradient } from 'expo-linear-gradient';
import { LMX, FONT, sans, mono, shadow, decodeEntities } from '../theme';
import { CATEGORIES as STATIC_CATS } from '../data';
import { Icon } from '../Icon';
import { CategoryGlyph } from '../Icon';
import {
  Screen, AppBar, IconBtn, Button, ProductCard, SectionHeader, CategoryChip, Chip, ActivePill, BellButton,
} from '../components';
import { productsApi, Product as ApiProduct, HomeBanner } from '../api/products';
import { get, friendlyError } from '../api/client';
import { BannerCarousel } from '../components/BannerCarousel';
import { StoreApplicationBanner } from '../components/StoreApplicationBanner';
import { useOfferStores } from './stores';
import { HomeSections } from '../components/HomeSections';
import { OfferStoresRail } from '../components/OfferStoresRail';
import { homeApi } from '../api/home';
import { ErrorState, SkeletonRail } from '../components/StateViews';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../context/AuthContext';
import { t } from '../i18n';
import { notifyInputFocus } from '../hooks/useKeyboardScroll';

// Homepage should surface PRODUCTS first, not categories. The category grid is hidden
// here (categories remain reachable via the menu drawer and the Categories tab).
// Flip to true to bring the homepage grid back.
const SHOW_HOME_CATEGORIES = false;

// "How to order" step illustrations (same images as the website)
const STEP_IMAGES = [
  require('../../assets/steps/step-1.png'),
  require('../../assets/steps/step-2.png'),
  require('../../assets/steps/step-3.png'),
  require('../../assets/steps/step-4.png'),
  require('../../assets/steps/step-5.png'),
  require('../../assets/steps/step-6.png'),
];

function TimePill({ v }: { v: string }) {
  return (
    <View style={{ backgroundColor: LMX.navy, borderRadius: 5, paddingHorizontal: 6, paddingVertical: 3 }}>
      <Text style={{ fontFamily: sans(700), fontSize: 11, color: '#fff' }}>{v}</Text>
    </View>
  );
}

// Live flash-deals countdown — ticks every second, counts down to midnight (resets daily).
function FlashCountdown() {
  const calc = () => {
    const now = new Date();
    const end = new Date(now);
    end.setHours(24, 0, 0, 0);
    let diff = Math.max(0, Math.floor((end.getTime() - now.getTime()) / 1000));
    const h = Math.floor(diff / 3600); diff -= h * 3600;
    const m = Math.floor(diff / 60); const s = diff - m * 60;
    const pad = (n: number) => String(n).padStart(2, '0');
    return { h: pad(h), m: pad(m), s: pad(s) };
  };
  const [tm, setT] = useState(calc);
  useEffect(() => {
    const id = setInterval(() => setT(calc()), 1000);
    return () => clearInterval(id);
  }, []);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3, marginLeft: 4 }}>
      <TimePill v={tm.h} /><Text style={{ color: LMX.ink50, fontSize: 11 }}>:</Text>
      <TimePill v={tm.m} /><Text style={{ color: LMX.ink50, fontSize: 11 }}>:</Text>
      <TimePill v={tm.s} />
    </View>
  );
}

function SectionRow({ icon, title, onViewAll }: { icon: string; title: string; onViewAll?: () => void }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingTop: 20, paddingBottom: 12 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
        <Text style={{ fontSize: 18 }}>{icon}</Text>
        <Text style={{ fontSize: 16, fontFamily: sans(700), color: LMX.ink }}>{title}</Text>
      </View>
      <Pressable onPress={onViewAll} style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
        <Text style={{ fontSize: 12, fontFamily: sans(500), color: LMX.brand }}>{t('Voir tout')}</Text>
        <Icon name="chevR" size={12} color={LMX.brand} />
      </Pressable>
    </View>
  );
}

function useHomeData() {
  // Cached + deduped across navigations (TanStack Query). A load where every product
  // request failed throws, so it is reported as an error and never cached; a partial
  // load is shown but considered stale, so the next visit retries it.
  const q = useQuery({
    queryKey: ['home'],
    queryFn: async () => {
      const [cRes, aRes, fRes, nRes, tRes, ftRes] = await Promise.allSettled([
        get<{ categories: any[] }>('/categories'),
        productsApi.list({ per_page: 24, local: 1 }),
        productsApi.flashDeals(),
        productsApi.newArrivals(),
        productsApi.trending(),
        productsApi.featured(),
      ]);
      const productResults = [aRes, fRes, nRes, tRes, ftRes];
      const failed = productResults.filter(r => r.status === 'rejected') as PromiseRejectedResult[];
      if (failed.length === productResults.length) throw failed[0].reason;
      return {
        cats:        (cRes.status === 'fulfilled' && cRes.value.categories?.length) ? cRes.value.categories : STATIC_CATS,
        all:         aRes.status === 'fulfilled' ? (aRes.value.products ?? []) : [],
        flashDeals:  fRes.status === 'fulfilled' ? (fRes.value.products ?? []) : [],
        newArrivals: nRes.status === 'fulfilled' ? (nRes.value.products ?? []) : [],
        trending:    tRes.status === 'fulfilled' ? (tRes.value.products ?? []) : [],
        featured:    ftRes.status === 'fulfilled' ? (ftRes.value.products ?? []) : [],
        partial:     failed.length > 0 || cRes.status === 'rejected',
      };
    },
    staleTime: query => (query.state.data?.partial ? 0 : 1000 * 60 * 2),
  });
  const data = q.data;

  return {
    cats:        data?.cats ?? STATIC_CATS,
    all:         data?.all ?? [],
    flashDeals:  data?.flashDeals ?? [],
    newArrivals: data?.newArrivals ?? [],
    trending:    data?.trending ?? [],
    featured:    data?.featured ?? [],
    partial:     !!data?.partial,
    loading:     q.isLoading,
    error:       q.isError && !data ? q.error : null,
    refreshing:  q.isRefetching,
    refetch:     q.refetch,
  };
}

/** Admin-managed homepage banners. Failure or none → the built-in hero is shown. */
function useHomeBanners() {
  const q = useQuery({
    queryKey: ['home-banners'],
    queryFn: async () => {
      const r = await productsApi.banners();
      return (r?.banners ?? []).filter(b => !!b.image).slice(0, 5);
    },
    retry: 1,
  });
  return { banners: q.data ?? [], refetch: q.refetch };
}

// Map API product to the shape ProductCard expects
function apiToCard(p: ApiProduct) {
  return {
    id: String(p.id),
    name: decodeEntities(p.name),
    slug: p.slug,
    price: p.price,
    was: p.regular_price > p.price ? p.regular_price : null,
    off: p.off,
    cat: String(p.categories?.[0] ?? ''),
    seller: decodeEntities(p.seller),
    rating: p.rating,
    reviews: p.reviews,
    sold: p.sold,
    image: p.image,
    is_usa: p.is_usa,
    delivery_estimate: p.delivery_estimate,
  };
}

// Horizontal product rail backed by real API products (no static placeholders).
// Phones: 150-wide cards that scroll. Tablets: cards sized so the row is filled; when there are
// fewer products than fit on one row, they share the full width (no empty space on the right).
function ProductRail({ products, nav }: { products: ApiProduct[]; nav: any }) {
  const { width } = useWindowDimensions();
  const list = products.slice(0, 12);
  const open = (p: ApiProduct) => nav.navigate('ProductDetail', { productId: p.id });
  const GAP = 12, avail = width - 32;
  if (width >= 600) {
    const cols = Math.max(4, Math.floor((avail + GAP) / (190 + GAP)));
    if (list.length < cols) {
      return (
        <View style={{ flexDirection: 'row', gap: GAP, paddingHorizontal: 16, paddingBottom: 16 }}>
          {list.map(p => (
            <View key={p.id} style={{ flex: 1, minWidth: 0 }}>
              <ProductCard product={apiToCard(p) as any} variant="list" onPress={() => open(p)} />
            </View>
          ))}
        </View>
      );
    }
    const cardW = Math.floor((avail - GAP * (cols - 1)) / cols);
    return (
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: GAP, paddingHorizontal: 16, paddingBottom: 16 }}>
        {list.map(p => (
          <View key={p.id} style={{ width: cardW }}>
            <ProductCard product={apiToCard(p) as any} onPress={() => open(p)} />
          </View>
        ))}
      </ScrollView>
    );
  }
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: GAP, paddingHorizontal: 16, paddingBottom: 16 }}>
      {list.map(p => (
        <View key={p.id} style={{ width: 150 }}>
          <ProductCard product={apiToCard(p) as any} onPress={() => open(p)} />
        </View>
      ))}
    </ScrollView>
  );
}

const { width: SCREEN_W } = Dimensions.get('window');
const PANEL_W = Math.min(SCREEN_W * 0.86, 360);

const MENU_SERVICES: { icon: any; label: string; route: string }[] = [
  { icon: 'truck',      label: 'Suivi de commande',   route: 'TrackEntry' },
  { icon: 'headset',    label: "Centre d'aide",       route: 'Help' },
  { icon: 'storefront', label: 'Vendre sur Loomodex', route: 'Seller' },
];

function MenuRow({ children, onPress }: { children: React.ReactNode; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 9 }}>
      {children}
    </Pressable>
  );
}

function MenuDrawer({ visible, onClose, cats, nav }: { visible: boolean; onClose: () => void; cats: any[]; nav: any }) {
  const insets = useSafeAreaInsets();
  const { cart } = useCart();
  const offerStores = useOfferStores().data?.stores ?? [];
  const tx = React.useRef(new Animated.Value(-PANEL_W)).current;
  const fade = React.useRef(new Animated.Value(0)).current;
  const [mounted, setMounted] = useState(visible);

  useEffect(() => {
    if (visible) {
      setMounted(true);
      Animated.parallel([
        Animated.timing(tx, { toValue: 0, duration: 240, useNativeDriver: true }),
        Animated.timing(fade, { toValue: 1, duration: 240, useNativeDriver: true }),
      ]).start();
    } else {
      Animated.parallel([
        Animated.timing(tx, { toValue: -PANEL_W, duration: 200, useNativeDriver: true }),
        Animated.timing(fade, { toValue: 0, duration: 200, useNativeDriver: true }),
      ]).start(({ finished }) => { if (finished) setMounted(false); });
    }
  }, [visible]);

  const go = (route: string, params?: any) => { onClose(); setTimeout(() => nav.navigate(route, params), 230); };

  if (!mounted) return null;

  const sectionLabel = { fontFamily: sans(700), fontSize: 11, color: LMX.ink50, letterSpacing: 0.8, marginBottom: 8, marginTop: 4 } as const;

  return (
    <Modal visible transparent statusBarTranslucent animationType="none" onRequestClose={onClose}>
      <View style={{ flex: 1 }}>
        {/* Scrim */}
        <Animated.View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(11,31,58,0.45)', opacity: fade }}>
          <Pressable style={{ flex: 1 }} onPress={onClose} />
        </Animated.View>

        {/* Panel */}
        <Animated.View style={{ position: 'absolute', top: 0, left: 0, bottom: 0, width: PANEL_W, backgroundColor: LMX.surface, transform: [{ translateX: tx }], ...shadow('lg') }}>
          {/* Header */}
          <View style={{ paddingTop: insets.top + 10, paddingHorizontal: 18, paddingBottom: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: 1, borderBottomColor: LMX.hairline }}>
            <ExpoImage source={require('../../assets/logo.png')} style={{ width: 168, height: 38 }} contentFit="contain" />
            <Pressable onPress={onClose} style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: LMX.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="close" size={18} color={LMX.ink} />
            </Pressable>
          </View>

          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 16, paddingBottom: insets.bottom + 24 }}>
            {/* Account + Cart cards */}
            <View style={{ flexDirection: 'row', gap: 12, marginBottom: 22 }}>
              <Pressable onPress={() => go('Account')} style={{ flex: 1, backgroundColor: LMX.brandSoft, borderRadius: 16, padding: 14 }}>
                <View style={{ width: 36, height: 36, borderRadius: 11, backgroundColor: LMX.brand, alignItems: 'center', justifyContent: 'center', marginBottom: 10 }}>
                  <Icon name="user" size={18} color="#fff" />
                </View>
                <Text style={{ fontFamily: sans(700), fontSize: 13.5, color: LMX.ink }}>{t('Mon compte')}</Text>
                <Text style={{ fontFamily: sans(400), fontSize: 11, color: LMX.ink50, marginTop: 2 }}>{t('Gérer mes informations')}</Text>
              </Pressable>
              <Pressable onPress={() => go('Cart')} style={{ flex: 1, backgroundColor: LMX.accentSoft, borderRadius: 16, padding: 14 }}>
                <View style={{ width: 36, height: 36, borderRadius: 11, backgroundColor: LMX.accent, alignItems: 'center', justifyContent: 'center', marginBottom: 10 }}>
                  <Icon name="bag" size={18} color="#fff" />
                  {cart.item_count > 0 && (
                    <View style={{ position: 'absolute', top: -5, right: -6, minWidth: 17, height: 17, borderRadius: 9, paddingHorizontal: 4, backgroundColor: LMX.navy, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: LMX.accentSoft }}>
                      <Text style={{ color: '#fff', fontSize: 9, fontFamily: mono(700) }}>{cart.item_count}</Text>
                    </View>
                  )}
                </View>
                <Text style={{ fontFamily: sans(700), fontSize: 13.5, color: LMX.ink }}>{t('Mon panier')}</Text>
                <Text style={{ fontFamily: sans(400), fontSize: 11, color: LMX.ink50, marginTop: 2 }}>{t('Voir mes articles')}</Text>
              </Pressable>
            </View>

            {/* Categories */}
            <Text style={sectionLabel}>{t('CATÉGORIES')}</Text>
            {cats.map((cat: any) => {
              const id = cat.id ?? cat.slug;
              const label = decodeEntities(cat.name ?? cat.label ?? id).replace(/\n/g, ' ');
              return (
                <MenuRow key={id} onPress={() => go('Category', { categoryId: cat.id, categoryName: label })}>
                  <View style={{ width: 42, height: 42, borderRadius: 11, overflow: 'hidden', backgroundColor: cat.hue ?? LMX.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}>
                    {cat.image
                      ? <ExpoImage source={{ uri: cat.image }} style={{ width: '100%', height: '100%' }} contentFit="cover" />
                      : <CategoryGlyph id={id} size={22} />}
                  </View>
                  <Text style={{ flex: 1, fontFamily: sans(500), fontSize: 13.5, color: LMX.ink }}>{label}</Text>
                  <Icon name="chevR" size={16} color={LMX.ink30} />
                </MenuRow>
              );
            })}

            {/* Nos offres — configurable stores, below the categories and above Services */}
            {offerStores.length > 0 && (
              <>
                <Text style={[sectionLabel, { marginTop: 18 }]}>{t('NOS OFFRES')}</Text>
                {offerStores.slice(0, 6).map(s => (
                  <MenuRow key={s.id} onPress={() => go('OfferStore', { storeId: s.id, name: s.name })}>
                    <View style={{ width: 40, height: 40, borderRadius: 11, backgroundColor: LMX.surfaceAlt, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
                      {s.logo ? <Image source={{ uri: s.logo }} style={{ width: 40, height: 40 }} /> : <Icon name="storefront" size={19} color={LMX.brand} />}
                    </View>
                    <Text style={{ flex: 1, fontFamily: sans(500), fontSize: 13.5, color: LMX.ink }}>{decodeEntities(s.name)}</Text>
                    <Icon name="chevR" size={16} color={LMX.ink30} />
                  </MenuRow>
                ))}
                {offerStores.length > 6 && (
                  <MenuRow onPress={() => go('OfferStores')}>
                    <View style={{ width: 40, height: 40, borderRadius: 11, backgroundColor: LMX.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}>
                      <Icon name="grid" size={19} color={LMX.brand} />
                    </View>
                    <Text style={{ flex: 1, fontFamily: sans(500), fontSize: 13.5, color: LMX.ink }}>{t('Toutes les offres')}</Text>
                    <Icon name="chevR" size={16} color={LMX.ink30} />
                  </MenuRow>
                )}
              </>
            )}

            {/* Services */}
            <Text style={[sectionLabel, { marginTop: 18 }]}>{t('SERVICES')}</Text>
            {MENU_SERVICES.map((s) => (
              <MenuRow key={s.label} onPress={() => go(s.route)}>
                <View style={{ width: 40, height: 40, borderRadius: 11, backgroundColor: LMX.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}>
                  <Icon name={s.icon} size={19} color={LMX.brand} />
                </View>
                <Text style={{ flex: 1, fontFamily: sans(500), fontSize: 13.5, color: LMX.ink }}>{t(s.label)}</Text>
                <Icon name="chevR" size={16} color={LMX.ink30} />
              </MenuRow>
            ))}

            {/* Help card */}
            <View style={{ marginTop: 22, backgroundColor: LMX.brandSoft, borderRadius: 16, padding: 16 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 14 }}>
                <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: LMX.brand, alignItems: 'center', justifyContent: 'center' }}>
                  <Icon name="headset" size={21} color="#fff" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontFamily: sans(700), fontSize: 13.5, color: LMX.ink }}>{t("Besoin d'aide ?")}</Text>
                  <Text style={{ fontFamily: sans(400), fontSize: 11.5, color: LMX.ink50, marginTop: 2, lineHeight: 16 }}>{t('Notre équipe est disponible pour vous aider.')}</Text>
                </View>
              </View>
              <Pressable onPress={() => go('Help')} style={{ backgroundColor: LMX.brand, borderRadius: 12, paddingVertical: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
                <Icon name="msg" size={16} color="#fff" />
                <Text style={{ fontFamily: sans(700), fontSize: 13, color: '#fff' }}>{t('Chat en direct')}</Text>
              </Pressable>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: 10 }}>
                <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: LMX.emerald }} />
                <Text style={{ fontSize: 11, color: LMX.ink50, fontFamily: sans(500) }}>{t('Réponse rapide')}</Text>
              </View>
            </View>
          </ScrollView>
        </Animated.View>
      </View>
    </Modal>
  );
}

export function ScreenHome() {
  const nav = useNavigation<any>();
  const { isVendor, isDriver, isLogistics, isSupport } = useAuth();
  const { cats, all, flashDeals, newArrivals, trending, featured, loading, error, partial, refreshing, refetch } = useHomeData();
  const { banners, refetch: refetchBanners } = useHomeBanners();
  // New home design, fully managed in wp-admin → Loomodex → Home page (no app update needed).
  // If it cannot be loaded, the previous home sections below are shown instead.
  const { data: homeLayout, refetch: refetchLayout } = useQuery({ queryKey: ['home-layout'], queryFn: () => homeApi.layout(), staleTime: 60 * 1000 });
  const [menuOpen, setMenuOpen] = useState(false);
  const [pulling, setPulling] = useState(false);

  const onRefresh = async () => {
    setPulling(true);
    try { await Promise.all([refetch(), refetchBanners(), refetchLayout()]); } finally { setPulling(false); }
  };

  const openBanner = (b: HomeBanner) => {
    const v = String(b.link_value ?? '').trim();
    if (b.link_type === 'product' && Number(v)) nav.navigate('ProductDetail', { productId: Number(v) });
    else if (b.link_type === 'category' && Number(v)) nav.navigate('Category', { categoryId: Number(v), categoryName: b.title || undefined });
    else if (b.link_type === 'store' && Number(v)) nav.navigate('OfferStore', { storeId: Number(v), name: b.title || undefined });
    else if (b.link_type === 'url' && (v || b.url)) Linking.openURL(v || b.url).catch(() => {});
  };

  // Staff shortcut to their dashboard
  const staffDash = isDriver
    ? { route: 'Driver', label: t('Tableau de bord livreur'), sub: t('Voir mes livraisons'), icon: 'truck' as const }
    : isLogistics
    ? { route: 'Logistics', label: t('Opérations logistique'), sub: t('Assigner les livreurs'), icon: 'truck' as const }
    : isSupport
    ? { route: 'CS', label: t('Support client'), sub: t('Confirmer les commandes'), icon: 'headset' as const }
    : isVendor
    ? { route: 'Seller', label: t('Tableau de bord vendeur'), sub: t('Ventes, commandes, produits'), icon: 'storefront' as const }
    : null;

  // Each rail uses its dedicated endpoint, falling back to the general product list — never static placeholders
  const fdRail = flashDeals.length ? flashDeals : all;
  const naRail = newArrivals.length ? newArrivals : all;
  const ftRail = featured.length ? featured : all;
  const trRail = trending.length ? trending : all;

  // Category hue map for local display
  const hueMap: Record<string, string> = {
    beauty: '#FFF0E5', laptops: '#E8EFFE', electronics: '#E5F5FF',
    fashion: '#F0E8FF', home: '#FFF8E1', phones: '#E8EFFE',
    baby: '#FEF3C7', sports: '#D1FAE5',
  };

  return (
    <Screen bg={LMX.bg} topBg={LMX.surface} padTop={false} refreshControl={<RefreshControl refreshing={pulling} onRefresh={onRefresh} colors={[LMX.brand]} tintColor={LMX.brand} />}>

      {/* Compact header — menu, logo, bell, cart (white band continues under the status bar) */}
      <View style={{ paddingHorizontal: 16, paddingTop: 6, paddingBottom: 6, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: LMX.surface }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Pressable onPress={() => setMenuOpen(true)} accessibilityLabel={t('Menu')} style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: LMX.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="list" size={19} color={LMX.ink} />
          </Pressable>
          <ExpoImage source={require('../../assets/logo.png')} style={{ width: 140, height: 32 }} contentFit="contain" />
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <BellButton bg={LMX.surfaceAlt} />
          <Pressable onPress={() => nav.navigate('Cart')} accessibilityLabel={t('Panier')} style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: LMX.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="bag" size={17} color={LMX.ink} />
          </Pressable>
        </View>
      </View>

      {/* Sidebar menu */}
      <MenuDrawer visible={menuOpen} onClose={() => setMenuOpen(false)} cats={cats} nav={nav} />

      {/* Search bar */}
      <View style={{ paddingHorizontal: 16, paddingTop: 4, paddingBottom: 10, backgroundColor: LMX.surface }}>
        <Pressable onPress={() => nav.navigate('Search')} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: LMX.bg, borderRadius: 999, paddingHorizontal: 16, height: 40, borderWidth: 1, borderColor: LMX.border }}>
          <Icon name="search" size={16} color={LMX.ink50} />
          <Text style={{ flex: 1, fontSize: 13, color: LMX.ink50, fontFamily: sans(400) }}>{t('Rechercher un produit, un vendeur...')}</Text>
          <Icon name="mic" size={16} color={LMX.ink50} />
        </Pressable>
      </View>

      {/* Seller application waiting for (or refused by) the administrator */}
      <StoreApplicationBanner style={{ paddingHorizontal: 16, paddingTop: 10 }} />

      {/* Short banner (≈ 2.6:1): admin banners (wp-admin → Homepage Banners); none / failed → compact built-in hero */}
      <View style={{ paddingHorizontal: 16, paddingTop: 10 }}>
        {banners.length > 0 ? (
          <BannerCarousel banners={banners} onPress={openBanner} />
        ) : (
          <Pressable onPress={() => nav.navigate('Category')} style={{ borderRadius: 16, overflow: 'hidden', ...shadow('sm') }}>
            <ImageBackground source={require('../../assets/banner.jpg')} style={{ width: '100%', aspectRatio: 2.6 }} resizeMode="cover">
              {/* Left-dark scrim keeps the text legible while the photo shows on the right */}
              <LinearGradient
                colors={['rgba(8,18,38,0.95)', 'rgba(8,18,38,0.7)', 'rgba(8,18,38,0.05)']}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 0 }}
                style={{ flex: 1, paddingHorizontal: 14, paddingVertical: 12, justifyContent: 'center' }}
              >
                <Text style={{ fontFamily: sans(800), fontSize: 17, color: '#fff', lineHeight: 21, maxWidth: '64%' }}>
                  {t('Vos achats, livrés avec soin !')}
                </Text>
                <View style={{ marginTop: 10, alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: LMX.accent, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 10 }}>
                  <Text style={{ color: '#fff', fontFamily: sans(800), fontSize: 12.5 }}>{t('Acheter maintenant')}</Text>
                  <Icon name="arrowR" size={13} color="#fff" />
                </View>
                <View style={{ position: 'absolute', bottom: 8, right: 8, flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: LMX.accent, borderRadius: 8, paddingVertical: 4, paddingHorizontal: 7 }}>
                  <Icon name="shield" size={10} color="#fff" />
                  <Text style={{ color: '#fff', fontFamily: sans(700), fontSize: 8, textTransform: 'uppercase', letterSpacing: 0.3 }}>{t('Confiance garantie')}</Text>
                </View>
              </LinearGradient>
            </ImageBackground>
          </Pressable>
        )}
      </View>

      {homeLayout?.sections?.length ? (
        <HomeSections layout={homeLayout} nav={nav} header={staffDash ? (
          <View style={{ paddingHorizontal: 16, paddingTop: 12 }}>
            <Pressable onPress={() => nav.navigate(staffDash.route)} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: LMX.navy, borderRadius: 16, padding: 14 }}>
              <Icon name={staffDash.icon} size={19} color="#fff" />
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 14, fontFamily: sans(700), color: '#fff' }}>{staffDash.label}</Text>
                <Text style={{ fontSize: 11.5, color: '#fff', opacity: 0.7, marginTop: 2 }}>{staffDash.sub}</Text>
              </View>
              <Icon name="chevR" size={16} color="#fff" />
            </Pressable>
          </View>
        ) : undefined} />
      ) : (<>
      {/* Trust tiles — compact 2×2 reassurance grid right under the banner */}
      <View style={{ paddingHorizontal: 16, paddingTop: 8, flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 6 }}>
        {[
          { icon: 'truck',  title: t('Livraison 3h–48h'),       sub: t('à Conakry'),             tint: LMX.brand,     bg: LMX.brandSoft },
          { icon: 'money',  title: t('Paiement à la livraison'), sub: t('Sans frais'),            tint: LMX.accent,    bg: LMX.accentSoft },
          { icon: 'shield', title: t('Produits vérifiés'),       sub: t('Vendeurs de confiance'), tint: LMX.emerald,   bg: LMX.emeraldSoft },
          { icon: 'key',    title: t('Livraison OTP'),           sub: t('Sécurisée par code'),    tint: LMX.brandDeep, bg: LMX.brandSoft },
        ].map(b => (
          <View key={b.title} style={{ width: '49%', height: 40, backgroundColor: LMX.surface, borderRadius: 12, borderWidth: 1, borderColor: LMX.border, paddingHorizontal: 8, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <View style={{ width: 26, height: 26, borderRadius: 8, backgroundColor: b.bg, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name={b.icon as any} size={14} color={b.tint} />
            </View>
            <View style={{ flex: 1 }}>
              <Text numberOfLines={1} style={{ fontSize: 11, fontFamily: sans(700), color: LMX.ink, lineHeight: 14 }}>{b.title}</Text>
              <Text numberOfLines={1} style={{ fontSize: 9.5, color: LMX.ink50 }}>{b.sub}</Text>
            </View>
          </View>
        ))}
      </View>

      {/* "Nos offres" stores (fix-list 24) */}
      <OfferStoresRail nav={nav} />

      {/* Shop by categories — gradient grid. Hidden so the homepage shows products
          first (SHOW_HOME_CATEGORIES flag above); categories stay in the menu/tab. */}
      {SHOW_HOME_CATEGORIES && (
      <View style={{ paddingHorizontal: 14, paddingTop: 18 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 14 }}>
          <View style={{ width: 34, height: 34, borderRadius: 10, backgroundColor: LMX.brand, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="bag" size={18} color="#fff" />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 17, fontFamily: sans(700), color: LMX.navy, letterSpacing: 0.2 }}>{t('Parcourir les catégories')}</Text>
            <Text style={{ fontSize: 11.5, color: LMX.ink50, marginTop: 1 }}>{t('Trouvez exactement ce que vous cherchez, plus rapidement')}</Text>
          </View>
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' }}>
          {cats.map((cat: any) => {
            const slug  = cat.slug ?? cat.id;
            const label = decodeEntities(cat.name ?? cat.label ?? slug);
            return (
              <Pressable
                key={cat.id ?? cat.slug}
                onPress={() => nav.navigate('Category', { categoryId: cat.id, categoryName: label })}
                style={{ width: '48%', marginBottom: 14 }}
              >
                <View style={{ borderRadius: 16, overflow: 'hidden', aspectRatio: 1.3, backgroundColor: LMX.navy, ...shadow('sm') }}>
                  {cat.image
                    ? <ExpoImage source={{ uri: cat.image }} style={{ width: '100%', height: '100%' }} contentFit="cover" />
                    : (
                      <LinearGradient colors={['#E7EEFF', '#CBD9F5']} style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
                        <CategoryGlyph id={slug} size={46} />
                      </LinearGradient>
                    )
                  }
                  {/* dark gradient so the label is readable over any photo */}
                  <LinearGradient colors={['transparent', 'rgba(8,18,38,0.85)']} style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: '70%' }} />
                  <Text numberOfLines={2} style={{ position: 'absolute', left: 12, right: 12, bottom: 10, fontSize: 13.5, fontFamily: sans(700), color: '#fff', lineHeight: 17 }}>{label}</Text>
                </View>
              </Pressable>
            );
          })}
        </View>
      </View>
      )}

      {loading ? (
        <View>
          <SkeletonRail />
          <SkeletonRail />
        </View>
      ) : error ? (
        <View style={{ marginTop: 8, backgroundColor: LMX.surface }}>
          <ErrorState
            title={t('Impossible de charger les produits')}
            message={friendlyError(error)}
            onRetry={() => refetch()}
            retrying={refreshing}
          />
        </View>
      ) : (
        <>
          {partial && (
            <Pressable onPress={() => refetch()} style={{ marginHorizontal: 14, marginTop: 12, flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: LMX.accentSoft, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 10 }}>
              <Icon name="refresh" size={15} color={LMX.accent} />
              <Text style={{ flex: 1, fontSize: 12, color: LMX.ink70, lineHeight: 16 }}>{t("Certaines sections n'ont pas pu être chargées.")}</Text>
              <Text style={{ fontSize: 12, fontFamily: sans(700), color: LMX.accent }}>{refreshing ? t('Chargement…') : t('Réessayer')}</Text>
            </Pressable>
          )}
          {/* Flash Deals */}
          {fdRail.length > 0 && (
            <View style={{ backgroundColor: LMX.surface, marginTop: 10 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingTop: 10, paddingBottom: 8 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
                  <Text style={{ fontSize: 18 }}>⚡</Text>
                  <Text style={{ fontSize: 16, fontFamily: sans(700), color: LMX.ink }}>{t('Offres flash')}</Text>
                  <FlashCountdown />
                </View>
                <Pressable style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }} onPress={() => nav.navigate('Category')}>
                  <Text style={{ fontSize: 12, fontFamily: sans(500), color: LMX.brand }}>{t('Voir tout')}</Text>
                  <Icon name="chevR" size={12} color={LMX.brand} />
                </Pressable>
              </View>
              <ProductRail products={fdRail} nav={nav} />
            </View>
          )}

          {/* Below the first product rail: staff shortcut + USA Store doorway (kept out of the first screen so products show first) */}
          {/* Staff dashboard shortcut */}
          {staffDash && (
            <View style={{ paddingHorizontal: 16, paddingTop: 12 }}>
              <Pressable onPress={() => nav.navigate(staffDash.route)} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: LMX.navy, borderRadius: 16, padding: 14 }}>
                <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.14)', alignItems: 'center', justifyContent: 'center' }}>
                  <Icon name={staffDash.icon} size={19} color="#fff" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 14, fontFamily: sans(700), color: '#fff' }}>{staffDash.label}</Text>
                  <Text style={{ fontSize: 11.5, color: '#fff', opacity: 0.7, marginTop: 2 }}>{staffDash.sub}</Text>
                </View>
                <Icon name="arrowR" size={16} color="#fff" />
              </Pressable>
            </View>
          )}
          {/* USA Store entry point — a separate catalogue, so it gets its own doorway
              rather than being mixed into the category grid */}
          <View style={{ paddingHorizontal: 14, paddingTop: 12 }}>
            <Pressable
              onPress={() => nav.navigate('UsaStore')}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: LMX.navy, borderRadius: 16, padding: 14 }}
            >
              <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.14)', alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ fontSize: 19 }}>🇺🇸</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 13.5, fontFamily: sans(700), color: '#fff' }}>USA Store</Text>
                <Text style={{ fontSize: 11, color: 'rgba(255,255,255,0.7)', marginTop: 2 }}>
                  {t('iPhone, MacBook, AirPods — importés des États-Unis')}
                </Text>
              </View>
              <Icon name="arrowR" size={16} color="#fff" />
            </Pressable>
          </View>

          {/* New Arrivals */}
          {naRail.length > 0 && (
            <View style={{ backgroundColor: LMX.surface, marginTop: 8 }}>
              <SectionRow icon="🆕" title={t('Nouveautés')} onViewAll={() => nav.navigate('Category')} />
              <ProductRail products={naRail} nav={nav} />
            </View>
          )}

          {/* Premium Selection */}
          {ftRail.length > 0 && (
            <View style={{ backgroundColor: LMX.surface, marginTop: 8 }}>
              <SectionRow icon="💎" title={t('Sélection Premium')} onViewAll={() => nav.navigate('Category')} />
              <ProductRail products={ftRail} nav={nav} />
            </View>
          )}

          {/* Trending */}
          {trRail.length > 0 && (
            <View style={{ backgroundColor: LMX.surface, marginTop: 8 }}>
              <SectionRow icon="🚀" title={t('Tendances')} onViewAll={() => nav.navigate('Category')} />
              <ProductRail products={trRail} nav={nav} />
            </View>
          )}

          {/* Recommended */}
          {all.length > 0 && (
            <View style={{ backgroundColor: LMX.surface, marginTop: 8, marginBottom: 8 }}>
              <SectionRow icon="⭐" title={t('Recommandés')} onViewAll={() => nav.navigate('Category')} />
              <ProductRail products={all} nav={nav} />
            </View>
          )}

          {/* Featured category banners (matches website) */}
          <View style={{ paddingHorizontal: 16, paddingTop: 14, gap: 12 }}>
            {[
              { title: t('Téléphones'), sub: t('Les derniers smartphones aux meilleurs prix'), icon: 'phone', kw: ['phone', 'téléph', 'telef', 'smartphone'], colors: ['#1E5FD6', '#0A1A4A'] as [string, string] },
              { title: t('Mode'),       sub: t('La mode tendance pour hommes et femmes'),       icon: 'bag',   kw: ['mode', 'fashion', 'vêtem', 'chauss'],            colors: ['#F97316', '#B23B0A'] as [string, string] },
              { title: t('Beauté'),     sub: t('Soins de la peau, parfums et toilettage'),      icon: 'star',  kw: ['beaut', 'beauty', 'soin', 'parfum'],             colors: ['#7C3AED', '#4C1D95'] as [string, string] },
            ].map((f, i) => {
              const cat = cats.find((c: any) => {
                const s = ((c.slug ?? '') + ' ' + (c.name ?? c.label ?? '')).toLowerCase();
                return f.kw.some(k => s.includes(k));
              });
              const go = () => cat
                ? nav.navigate('Category', { categoryId: cat.id, categoryName: decodeEntities(cat.name ?? f.title) })
                : nav.navigate('Category');
              return (
                <Pressable key={i} onPress={go}>
                  <LinearGradient colors={f.colors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ borderRadius: LMX.r.lg, padding: 20, overflow: 'hidden' }}>
                    <View style={{ position: 'absolute', right: -12, top: 18, width: 120, height: 120, borderRadius: 60, backgroundColor: 'rgba(255,255,255,0.10)', alignItems: 'center', justifyContent: 'center' }}>
                      <Icon name={f.icon as any} size={42} color="rgba(255,255,255,0.45)" />
                    </View>
                    <Text style={{ fontSize: 20, fontFamily: sans(800), color: '#fff', marginBottom: 4 }}>{f.title}</Text>
                    <Text style={{ fontSize: 12.5, color: 'rgba(255,255,255,0.9)', marginBottom: 14 }}>{f.sub}</Text>
                    <View style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: 'rgba(255,255,255,0.2)', borderRadius: 10, paddingHorizontal: 14, paddingVertical: 9 }}>
                      <Text style={{ fontSize: 13, fontFamily: sans(700), color: '#fff' }}>{t('Acheter maintenant')}</Text>
                      <Icon name="arrowR" size={14} color="#fff" />
                    </View>
                  </LinearGradient>
                </Pressable>
              );
            })}
          </View>

          {/* Weekly promo banner (matches website) */}
          <View style={{ paddingHorizontal: 16, paddingTop: 14 }}>
            <LinearGradient colors={['#FF7A00', '#FFB04A', '#1E6BFF']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ borderRadius: LMX.r.lg, padding: 20 }}>
              <Text style={{ fontSize: 19, fontFamily: sans(800), color: '#fff', marginBottom: 6 }}>{t('Offres Spéciales de la Semaine !')}</Text>
              <Text style={{ fontSize: 12.5, color: 'rgba(255,255,255,0.92)', lineHeight: 18, marginBottom: 14 }}>
                {t("Jusqu'à 50% de réduction sur l'électronique, la mode et plus encore. Ne manquez pas ces offres incroyables !")}
              </Text>
              <Pressable onPress={() => nav.navigate('Category')} style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#fff', borderRadius: 12, paddingHorizontal: 16, paddingVertical: 11 }}>
                <Icon name="bag" size={16} color={LMX.ink} />
                <Text style={{ fontSize: 13.5, fontFamily: sans(700), color: LMX.ink }}>{t('Voir les offres')}</Text>
              </Pressable>
            </LinearGradient>
          </View>

          {/* Stats bar (matches website) */}
          <View style={{ paddingHorizontal: 16, paddingTop: 16, paddingBottom: 10 }}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', backgroundColor: LMX.surface, borderRadius: LMX.r.lg, borderWidth: 1, borderColor: LMX.border, paddingVertical: 16 }}>
              {[
                { n: '100+', l: t('Produits disponibles') },
                { n: '50+',  l: t('Clients satisfaits') },
                { n: '10+',  l: t('Vendeurs Vérifiés') },
                { n: '24/7', l: t('Support client') },
              ].map((s, i) => (
                <View key={i} style={{ width: '50%', alignItems: 'center', paddingVertical: 10 }}>
                  <Text style={{ fontSize: 24, fontFamily: sans(800), color: LMX.brand }}>{s.n}</Text>
                  <Text style={{ fontSize: 12, color: LMX.ink50, marginTop: 2 }}>{s.l}</Text>
                </View>
              ))}
            </View>
          </View>

          {/* Customer testimonials (matches website) */}
          <View style={{ paddingTop: 18, paddingBottom: 10 }}>
            <Text style={{ paddingHorizontal: 16, fontSize: 16, fontFamily: sans(700), color: LMX.ink, marginBottom: 12 }}>{t('Ce que disent nos clients')}</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12, paddingHorizontal: 16 }}>
              {[
                { quote: t("Livraison rapide et produits de grande qualité. Loomodex est désormais ma référence pour l'électronique !"), initials: 'AM', name: 'Amadou M.', role: 'Conakry' },
                { quote: t("J'adore la variété d'articles de mode disponibles. Les prix sont très abordables et le paiement à la livraison est super pratique."), initials: 'FB', name: 'Fatoumata B.', role: 'Kindia' },
                { quote: t('En tant que vendeur, la plateforme est très facile à utiliser. Je gère ma boutique et suis mes commandes sans effort.'), initials: 'IK', name: 'Ibrahim K.', role: t('Vendeur vérifié') },
              ].map((tt, i) => (
                <View key={i} style={{ width: 280, backgroundColor: LMX.surface, borderRadius: LMX.r.lg, borderWidth: 1, borderColor: LMX.border, padding: 16 }}>
                  <Text style={{ fontSize: 32, fontFamily: sans(800), color: LMX.brand, lineHeight: 30, marginBottom: 2 }}>“</Text>
                  <Text style={{ fontSize: 12.5, color: LMX.ink70, lineHeight: 18, marginBottom: 14 }}>{tt.quote}</Text>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                    <View style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: LMX.brand, alignItems: 'center', justifyContent: 'center' }}>
                      <Text style={{ fontSize: 13, fontFamily: sans(700), color: '#fff' }}>{tt.initials}</Text>
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: 13, fontFamily: sans(600), color: LMX.ink }}>{tt.name}</Text>
                      <Text style={{ fontSize: 11, color: LMX.ink50 }}>{tt.role}</Text>
                      <View style={{ flexDirection: 'row', gap: 1, marginTop: 2 }}>
                        {[1, 2, 3, 4, 5].map(s => <Icon key={s} name="star" size={11} color={LMX.amber} />)}
                      </View>
                    </View>
                  </View>
                </View>
              ))}
            </ScrollView>
          </View>

          {/* How to order — near the end (matches website) */}
          <View style={{ paddingHorizontal: 16, paddingTop: 18, paddingBottom: 18 }}>
            <View style={{ alignItems: 'center', marginBottom: 14 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#EAF1FF', borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6, marginBottom: 8 }}>
                <Icon name="receipt" size={12} color={LMX.brand} />
                <Text style={{ fontSize: 11, fontFamily: sans(700), color: LMX.brand, textTransform: 'uppercase' }}>{t('Guide simple')}</Text>
              </View>
              <Text style={{ fontSize: 18, fontFamily: sans(800), color: LMX.ink, textAlign: 'center' }}>{t('Comment commander sur Loomodex ?')}</Text>
              <Text style={{ fontSize: 12, color: LMX.ink50, textAlign: 'center', marginTop: 4 }}>{t('Suivez ces étapes simples pour commander en toute sécurité.')}</Text>
            </View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' }}>
              {[
                { icon: 'search',  title: t('Choisissez votre produit'),  desc: t("Parcourez l'application et sélectionnez le produit souhaité.") },
                { icon: 'bag',     title: t('Ajoutez au panier'),         desc: t('Ajoutez-le au panier et passez à la commande.') },
                { icon: 'receipt', title: t('Entrez vos informations'),   desc: t('Nom, téléphone, adresse, commune, quartier et point de repère.') },
                { icon: 'money',   title: t('Payez les frais de livraison'), desc: t('Payez les frais de livraison pour confirmer et réserver le livreur.') },
                { icon: 'truck',   title: t('Recevez votre commande'),    desc: t('Le livreur vous livre à votre adresse.') },
                { icon: 'shield',  title: t('Payez à la livraison'),      desc: t('Payez le produit après réception et vérification.') },
              ].map((s, i) => (
                <View key={i} style={{ width: '48%', backgroundColor: LMX.surface, borderRadius: LMX.r.lg, borderWidth: 1, borderColor: LMX.border, padding: 14, marginBottom: 12, alignItems: 'center' }}>
                  <View style={{ width: 24, height: 24, borderRadius: 12, backgroundColor: LMX.brand, alignItems: 'center', justifyContent: 'center', marginBottom: 8 }}>
                    <Text style={{ fontSize: 11, fontFamily: sans(700), color: '#fff' }}>{i + 1}</Text>
                  </View>
                  <ExpoImage source={STEP_IMAGES[i]} style={{ width: 76, height: 76, marginBottom: 8 }} contentFit="contain" />
                  <Text style={{ fontSize: 12.5, fontFamily: sans(700), color: LMX.ink, textAlign: 'center', marginBottom: 4 }}>{s.title}</Text>
                  <Text style={{ fontSize: 10.5, color: LMX.ink50, textAlign: 'center', lineHeight: 14 }}>{s.desc}</Text>
                </View>
              ))}
            </View>
          </View>
        </>
      )}

      </>)}
    </Screen>
  );
}

export function ScreenCategories() {
  const nav = useNavigation<any>();
  const { data, isLoading: loading } = useQuery({
    queryKey: ['categories'],
    queryFn: () => get<{ categories: any[] }>('/categories'),
  });
  const cats = data?.categories ?? [];
  const list = cats.length ? cats : STATIC_CATS;

  return (
    <Screen>
      <AppBar left={<View style={{ width: 38 }} />} title={t('Catégories')} right={<IconBtn icon="search" onPress={() => nav.navigate('Search')} />} />

      {/* Search entry */}
      <View style={{ paddingHorizontal: 16, paddingBottom: 14 }}>
        <Pressable onPress={() => nav.navigate('Search')} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: LMX.surfaceAlt, borderRadius: 999, paddingHorizontal: 14, height: 44 }}>
          <Icon name="search" size={16} color={LMX.ink70} />
          <Text style={{ fontSize: 13, color: LMX.ink50 }}>{t('Rechercher une catégorie ou un produit…')}</Text>
        </Pressable>
      </View>

      {loading ? (
        <View style={{ paddingTop: 50 }}><ActivityIndicator color={LMX.brand} size="large" /></View>
      ) : (
        <View style={{ paddingHorizontal: 16, flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' }}>
          {list.map((cat: any) => {
            const slug  = cat.slug ?? cat.id;
            const label = decodeEntities(cat.name ?? cat.label ?? slug);
            return (
              <Pressable
                key={cat.id ?? cat.slug}
                onPress={() => nav.navigate('Category', { categoryId: cat.id, categoryName: label })}
                style={{ width: '48.5%', marginBottom: 14 }}
              >
                <View style={{ borderRadius: 18, overflow: 'hidden', aspectRatio: 1.15, backgroundColor: LMX.navy, ...shadow('sm') }}>
                  {cat.image
                    ? <ExpoImage source={{ uri: cat.image }} style={{ width: '100%', height: '100%' }} contentFit="cover" />
                    : (
                      <LinearGradient colors={['#E7EEFF', '#CBD9F5']} style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
                        <CategoryGlyph id={slug} size={42} />
                      </LinearGradient>
                    )
                  }
                  <LinearGradient colors={['transparent', 'rgba(8,18,38,0.92)']} style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: '60%' }} />
                  <Text numberOfLines={2} style={{ position: 'absolute', left: 10, right: 10, bottom: 10, fontSize: 13, fontFamily: sans(700), color: '#fff', lineHeight: 16 }}>{label}</Text>
                </View>
              </Pressable>
            );
          })}
        </View>
      )}
    </Screen>
  );
}

export function ScreenCategory() {
  const nav   = useNavigation<any>();
  const route = useRoute<any>();
  const parentId: number | undefined   = route.params?.categoryId;
  const parentName: string | undefined = route.params?.categoryName;

  const [activeCat, setActiveCat] = useState<number | undefined>(parentId);
  const [subcats, setSubcats]     = useState<any[]>([]);
  const [orderby, setOrderby]     = useState('menu_order');
  const [query, setQuery]         = useState('');
  const [sortOpen, setSortOpen]   = useState(false);

  const SORTS = [
    { value: 'menu_order', label: 'Par défaut' },
    { value: 'popularity', label: 'Popularité' },
    { value: 'rating',     label: 'Note moyenne' },
    { value: 'date',       label: 'Plus récents' },
    { value: 'price',      label: 'Prix croissant' },
    { value: 'price-desc', label: 'Prix décroissant' },
  ];
  const currentSort = t(SORTS.find(s => s.value === orderby)?.label ?? 'Trier');

  const { data: catData, isLoading: loading } = useQuery({
    queryKey: ['category-products', activeCat ?? 0, orderby],
    queryFn: async () => {
      if (activeCat) {
        return get<{ products: ApiProduct[]; subcategories: any[] }>(`/categories/${activeCat}/products?orderby=${orderby}`);
      }
      const r = await productsApi.list({ orderby });
      return { products: r.products ?? [], subcategories: [] as any[] };
    },
  });
  const products = catData?.products ?? [];
  // Subcategories belong to the parent — keep them while browsing a child
  useEffect(() => {
    if (activeCat === parentId && catData?.subcategories) setSubcats(catData.subcategories);
  }, [catData, activeCat, parentId]);

  const shown = query.trim()
    ? products.filter(p => decodeEntities(p.name).toLowerCase().includes(query.trim().toLowerCase()))
    : products;

  return (
    <Screen>
      <AppBar
        left={<IconBtn icon="chevL" onPress={() => nav.goBack()} />}
        title={parentName ?? t('Produits')}
        right={<IconBtn icon="bag" onPress={() => nav.navigate('Cart')} />}
      />

      {/* Search within this category */}
      <View style={{ paddingHorizontal: 16, paddingBottom: 12 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: LMX.surface, borderRadius: 999, paddingHorizontal: 14, height: 44, borderWidth: 1, borderColor: LMX.border }}>
          <Icon name="search" size={16} color={LMX.ink50} />
          <TextInput onFocus={notifyInputFocus}
            value={query}
            onChangeText={setQuery}
            placeholder={t('Rechercher dans cette catégorie…')}
            placeholderTextColor={LMX.ink50}
            returnKeyType="search"
            style={{ flex: 1, fontSize: 13.5, color: LMX.ink, fontFamily: sans(400), padding: 0 }}
          />
          {query.length > 0 && (
            <Pressable onPress={() => setQuery('')}><Icon name="close" size={15} color={LMX.ink50} /></Pressable>
          )}
        </View>
      </View>

      {/* Subcategory selector */}
      {subcats.length > 0 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 16, gap: 8, paddingBottom: 12 }}>
          <Chip active={activeCat === parentId} onPress={() => setActiveCat(parentId)}>{t('Tout')}</Chip>
          {subcats.map(s => (
            <Chip key={s.id} active={activeCat === s.id} onPress={() => setActiveCat(s.id)}>{decodeEntities(s.name)}</Chip>
          ))}
        </ScrollView>
      )}

      {/* Result count + sort dropdown */}
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingBottom: 12 }}>
        <Text style={{ fontSize: 12, color: LMX.ink50 }}>{loading ? '' : shown.length !== 1 ? t('{n} produits', { n: shown.length }) : t('{n} produit', { n: shown.length })}</Text>
        <Pressable onPress={() => setSortOpen(true)} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: LMX.surface, borderWidth: 1, borderColor: LMX.border, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 8 }}>
          <Icon name="sliders" size={14} color={LMX.ink70} />
          <Text style={{ fontSize: 12.5, fontFamily: sans(600), color: LMX.ink }}>{currentSort}</Text>
          <Icon name="chevD" size={13} color={LMX.ink50} />
        </Pressable>
      </View>

      {/* Sort dropdown sheet */}
      <Modal visible={sortOpen} transparent animationType="fade" onRequestClose={() => setSortOpen(false)}>
        <Pressable onPress={() => setSortOpen(false)} style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end' }}>
          <Pressable onPress={() => {}} style={{ backgroundColor: LMX.bg, borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingBottom: 24 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 16, borderBottomWidth: 1, borderBottomColor: LMX.hairline }}>
              <Text style={{ fontSize: 15, fontFamily: sans(700), color: LMX.ink }}>{t('Trier par')}</Text>
              <Pressable onPress={() => setSortOpen(false)} style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: LMX.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}><Icon name="close" size={16} color={LMX.ink} /></Pressable>
            </View>
            {SORTS.map(s => {
              const active = s.value === orderby;
              return (
                <Pressable key={s.value} onPress={() => { setOrderby(s.value); setSortOpen(false); }} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 15, borderBottomWidth: 1, borderBottomColor: LMX.hairline, backgroundColor: active ? LMX.brandSoft : 'transparent' }}>
                  <Text style={{ fontSize: 14, fontFamily: sans(active ? 600 : 400), color: active ? LMX.brand : LMX.ink }}>{t(s.label)}</Text>
                  {active && <Icon name="check" size={16} color={LMX.brand} />}
                </Pressable>
              );
            })}
          </Pressable>
        </Pressable>
      </Modal>
      {loading
        ? <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator color={LMX.brand} size="large" /></View>
        : shown.length === 0
          ? <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 }}>
              <Icon name="bag" size={48} color={LMX.ink30} />
              <Text style={{ fontSize: 15, color: LMX.ink70, fontFamily: sans(500) }}>{query.trim() ? t('Aucun résultat pour « {q} »', { q: query.trim() }) : t('Aucun produit trouvé')}</Text>
            </View>
          : <>
              <View style={{ paddingHorizontal: 16, flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
                {shown.map(p => (
                  <View key={p.id} style={{ width: '47.5%' }}>
                    <ProductCard
                      product={{ id: String(p.id), name: p.name, slug: p.slug, price: p.price, was: p.regular_price > p.price ? p.regular_price : null, off: p.off, cat: '', seller: p.seller, rating: p.rating, reviews: p.reviews, sold: p.sold, image: p.image } as any}
                      onPress={() => nav.navigate('ProductDetail', { productId: p.id })}
                    />
                  </View>
                ))}
              </View>
            </>
      }
    </Screen>
  );
}

function KbKey({ children, wide, flex, accent }: { children: React.ReactNode; wide?: boolean; flex?: boolean; accent?: boolean }) {
  return (
    <View style={{
      width: wide ? 56 : undefined, flex: flex ? 1 : wide ? undefined : 1, height: 38, borderRadius: 6,
      backgroundColor: accent ? LMX.accent : '#fcfcfa', alignItems: 'center', justifyContent: 'center', ...shadow('sm'),
    }}>
      {typeof children === 'string' ? <Text style={{ fontSize: 16, color: accent ? '#fff' : LMX.ink }}>{children}</Text> : children}
    </View>
  );
}

const TRENDING_SEARCHES = ['Smartphone', 'Casque Bluetooth', 'Power bank', 'Parfum', 'Machine à café', 'Soins visage', 'Smart TV', 'Polo homme'];

export function ScreenSearch() {
  const nav = useNavigation<any>();
  const [query, setQuery]   = useState('');
  const [debounced, setDebounced] = useState('');
  useEffect(() => { const tid = setTimeout(() => setDebounced(query.trim()), 400); return () => clearTimeout(tid); }, [query]);
  const { data, isFetching: searching } = useQuery({
    queryKey: ['search', debounced],
    queryFn: () => productsApi.search(debounced),
    enabled: debounced.length >= 2,
  });
  const results = debounced.length >= 2 ? (data?.products ?? []) : [];

  const doSearch = (q: string) => {
    if (!q.trim()) return;
    nav.navigate('SearchResults', { query: q });
  };

  return (
    <Screen scroll={false}>
      <View style={{ paddingHorizontal: 16, paddingTop: 8, paddingBottom: 14, flexDirection: 'row', gap: 10, alignItems: 'center' }}>
        <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: LMX.surface, borderRadius: 999, paddingHorizontal: 14, height: 44, borderWidth: 1, borderColor: LMX.brand }}>
          <Icon name="search" size={18} color={LMX.ink} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            onSubmitEditing={() => doSearch(query)}
            placeholder={t('Rechercher un produit, un vendeur...')}
            placeholderTextColor={LMX.ink50}
            autoFocus
            returnKeyType="search"
            style={{ flex: 1, fontSize: 14, color: LMX.ink, fontFamily: sans(400), padding: 0 }}
          />
          {query.length > 0 && (
            <Pressable onPress={() => setQuery('')}>
              <Icon name="close" size={16} color={LMX.ink50} />
            </Pressable>
          )}
        </View>
        <Pressable onPress={() => nav.goBack()}>
          <Text style={{ fontSize: 14, fontFamily: sans(500), color: LMX.brand }}>{t('Annuler')}</Text>
        </Pressable>
      </View>

      {searching && <ActivityIndicator color={LMX.brand} style={{ marginTop: 16 }} />}

      {query.length >= 2 && !searching ? (
        <ScrollView style={{ flex: 1 }} showsVerticalScrollIndicator={false}>
          {results.length > 0 ? (
            <>
              <Text style={{ paddingHorizontal: 16, paddingBottom: 8, fontSize: 11, color: LMX.ink50, textTransform: 'uppercase', fontFamily: sans(600) }}>
                {t('{n} résultats', { n: results.length })}
              </Text>
              <View style={{ paddingHorizontal: 16, flexDirection: 'row', flexWrap: 'wrap', gap: 12, paddingBottom: 20 }}>
                {results.map(p => (
                  <View key={p.id} style={{ width: '47.5%' }}>
                    <ProductCard
                      product={{ id: String(p.id), name: p.name, slug: p.slug, price: p.price, was: p.regular_price > p.price ? p.regular_price : null, off: p.off, cat: '', seller: p.seller, rating: p.rating, reviews: p.reviews, sold: p.sold, image: p.image } as any}
                      onPress={() => nav.navigate('ProductDetail', { productId: p.id })}
                    />
                  </View>
                ))}
              </View>
            </>
          ) : (
            <View style={{ alignItems: 'center', paddingTop: 48, gap: 12 }}>
              <Icon name="search" size={40} color={LMX.ink30} />
              <Text style={{ fontSize: 15, color: LMX.ink70, fontFamily: sans(500) }}>{t('Aucun résultat pour "{q}"', { q: query })}</Text>
            </View>
          )}
        </ScrollView>
      ) : (
        <ScrollView style={{ flex: 1 }} showsVerticalScrollIndicator={false}>
          <View style={{ paddingHorizontal: 16, paddingTop: 4 }}>
            <Text style={{ fontSize: 11, color: LMX.ink50, textTransform: 'uppercase', fontFamily: sans(600), marginBottom: 10 }}>{t('Tendances à Conakry')}</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {TRENDING_SEARCHES.map(term => (
                <Chip key={term} onPress={() => doSearch(t(term))}>{t(term)}</Chip>
              ))}
            </View>
          </View>
        </ScrollView>
      )}
    </Screen>
  );
}

export function ScreenSearchResults() {
  const nav   = useNavigation<any>();
  const route = useRoute<any>();
  const initialQuery: string = route.params?.query ?? '';

  const [query, setQuery]   = useState(initialQuery);
  const { data, isLoading: loading } = useQuery({
    queryKey: ['search', query.trim()],
    queryFn: () => productsApi.search(query.trim()),
    enabled: !!query.trim(),
  });
  const results = data?.products ?? [];

  return (
    <Screen>
      <View style={{ paddingHorizontal: 16, paddingTop: 8, paddingBottom: 14, flexDirection: 'row', gap: 10, alignItems: 'center' }}>
        <IconBtn icon="chevL" onPress={() => nav.goBack()} />
        <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: LMX.surfaceAlt, borderRadius: 999, paddingHorizontal: 14, height: 42 }}>
          <Icon name="search" size={16} color={LMX.ink} />
          <TextInput onFocus={notifyInputFocus}
            value={query}
            onChangeText={setQuery}
            onSubmitEditing={() => {}}
            style={{ flex: 1, fontSize: 13.5, color: LMX.ink, fontFamily: sans(500), padding: 0 }}
            returnKeyType="search"
          />
          {query.length > 0 && <Pressable onPress={() => setQuery('')}><Icon name="close" size={14} color={LMX.ink50} /></Pressable>}
        </View>
      </View>

      {loading ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator color={LMX.brand} size="large" /></View>
      ) : (
        <>
          <Text style={{ paddingHorizontal: 16, fontSize: 12, color: LMX.ink50, marginBottom: 12 }}>
            <Text style={{ color: LMX.ink, fontFamily: sans(600) }}>{t('{n} résultats', { n: results.length })}</Text>{' '}{t('pour "{q}"', { q: query })}
          </Text>
          {results.length === 0 ? (
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 }}>
              <Icon name="search" size={48} color={LMX.ink30} />
              <Text style={{ fontSize: 15, color: LMX.ink70, fontFamily: sans(500) }}>{t('Aucun produit trouvé')}</Text>
              <Button variant="ghost" onPress={() => nav.goBack()}>{t('Retour')}</Button>
            </View>
          ) : (
            <View style={{ paddingHorizontal: 16, flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
              {results.map(p => (
                <View key={p.id} style={{ width: '47.5%' }}>
                  <ProductCard
                    product={{ id: String(p.id), name: p.name, slug: p.slug, price: p.price, was: p.regular_price > p.price ? p.regular_price : null, off: p.off, cat: '', seller: p.seller, rating: p.rating, reviews: p.reviews, sold: p.sold, image: p.image } as any}
                    onPress={() => nav.navigate('ProductDetail', { productId: p.id })}
                  />
                </View>
              ))}
            </View>
          )}
        </>
      )}
    </Screen>
  );
}
