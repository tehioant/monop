import type { PlayerView } from '@atlas/engine';
import { Image, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from '../i18n/locale.tsx';
import { countryName, countrySize } from './actions.ts';
import { cardArtwork, deckBack } from './cardArt.ts';
import { countryColor } from './theme.ts';

// Only the public count crosses this boundary, never the identities of hidden cards.
export function BackFan({ count }: { count: number }) {
  const visible = Math.min(count, 7);
  return (
    <View style={styles.fan}>
      {Array.from({ length: visible }, (_, i) => {
        const offset = i - (visible - 1) / 2;
        return <Image key={i} accessible={false} source={deckBack} style={[styles.back, {
          transform: [{ translateX: offset * 10 }, { translateY: offset * offset * 0.65 }, { rotate: `${offset * 8}deg` }],
        }]} />;
      })}
    </View>
  );
}

type Holdings = PlayerView['players'][number]['table'];

export function Stacks({ table }: { table: Holdings }) {
  const t = useTranslation();
  if (!table.length) return null;
  return (
    <View style={styles.rack}>
      {table.map(({ country, cities, complete, upgrades }) => {
        const id = cities.find(city => !city.startsWith('wild-')) ?? cities[0];
        if (!id) return null;
        const art = cardArtwork[id.startsWith('wild-any-') ? 'wild-any' : id];
        const size = countrySize(country);
        const name = countryName(country, t);
        return (
          <View key={country} style={styles.slot}>
            {cities.slice(1).map((city, i) => (
              <View key={city} style={[styles.paper, { top: (i + 1) * 2, left: i + 1 }]} />
            ))}
            <View style={[styles.paper, complete && styles.gold]}>
              <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.band, { backgroundColor: countryColor(country), fontSize: name.length > 6 ? 7 : 10 }]}>{name}</Text>
              {art && <Image accessible={false} source={art} style={styles.art} />}
              <Text style={styles.count} numberOfLines={1} adjustsFontSizeToFit>
                {complete && !upgrades.length ? '✓ ' : ''}{cities.length}/{size}{upgrades.length ? ` +${upgrades.length}` : ''}
              </Text>
            </View>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  fan: { height: 46, justifyContent: 'center', alignItems: 'center' },
  back: { position: 'absolute', width: 27, height: 38, borderRadius: 3, borderWidth: 1, borderColor: '#fff5db' },
  rack: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 2, marginTop: 4 },
  slot: { width: 47, height: 54 },
  paper: { position: 'absolute', width: 44, height: 48, borderRadius: 4, padding: 2, backgroundColor: '#fff6df', borderColor: '#baae91', borderWidth: 0.5 },
  gold: { backgroundColor: '#ffd36e', borderColor: '#ebb031' },
  band: { fontSize: 10, lineHeight: 13, textAlign: 'center', fontWeight: '700', color: '#fff' },
  art: { width: '100%', flex: 1 },
  count: { textAlign: 'center', fontSize: 11, lineHeight: 14, fontWeight: '800', color: '#132d40' },
});
