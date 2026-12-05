import React from 'react';
import { View, Text, Pressable, ScrollView } from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { useQuery } from '@tanstack/react-query';
import { LMX, sans, shadow, decodeEntities } from '../theme';
import { Icon } from '../Icon';
import { storesApi } from '../api/products';
import { t } from '../i18n';

/**
 * "Nos offres" on the app home (fix-list 24): a compact rail of the active stores (logo + name),
 * each opening its store screen; "Voir tout" opens the full list. Hidden when there is no store.
 */
export function OfferStoresRail({ nav }: { nav: any }) {
  const { data } = useQuery({ queryKey: ['offer-stores'], queryFn: () => storesApi.list(), staleTime: 5 * 60 * 1000 });
  const stores = data?.stores ?? [];
  if (!stores.length) return null;
  return (
    <View>
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', paddingHorizontal: 16, marginTop: 22, marginBottom: 10, gap: 8 }}>
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 21, fontFamily: sans(800), color: LMX.navy, letterSpacing: -0.3 }}>{t('Nos offres')}</Text>
          <Text style={{ fontSize: 12, color: LMX.ink50, marginTop: 2 }}>{t('Boutiques partenaires, sur devis ou rendez-vous')}</Text>
        </View>
        <Pressable onPress={() => nav.navigate('OfferStores')} hitSlop={8}>
          <Text style={{ fontSize: 13, fontFamily: sans(700), color: '#0A5BFF' }}>{t('Voir tout')}</Text>
        </Pressable>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 16, gap: 10 }}>
        {stores.map(s => (
          <Pressable key={s.id} onPress={() => nav.navigate('OfferStore', { storeId: s.id, name: s.name })}
            accessibilityRole="button" accessibilityLabel={decodeEntities(s.name)}
            style={{ width: 112, alignItems: 'center', gap: 8, paddingVertical: 12, paddingHorizontal: 8, backgroundColor: LMX.surface, borderRadius: 14, borderWidth: 1, borderColor: LMX.border }}>
            <View style={{ width: 60, height: 60, borderRadius: 30, overflow: 'hidden', backgroundColor: LMX.surfaceAlt, alignItems: 'center', justifyContent: 'center', ...shadow('sm') }}>
              {s.logo ? <ExpoImage source={{ uri: s.logo }} style={{ width: '100%', height: '100%' }} contentFit="cover" /> : <Icon name="storefront" size={26} color={LMX.brand} />}
            </View>
            <Text numberOfLines={2} style={{ fontSize: 12.5, fontFamily: sans(700), color: LMX.ink, textAlign: 'center', minHeight: 32 }}>{decodeEntities(s.name)}</Text>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}
