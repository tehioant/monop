import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTranslation } from '../i18n/locale.tsx';
import { RulesButton } from '../rules/RulesButton.tsx';
import { inProgress } from '../solo/solo.ts';
import { useSolo } from '../solo/store.ts';
import { SaveStatus } from '../solo/SaveStatus.tsx';
import { useFonts } from 'expo-font';
import { dismissTutorialOffer, shouldOfferTutorial } from '../tutorial/offer.ts';

export default function Home() {
  const t = useTranslation();
  // The solo game saved on the device, or left a moment ago. There is one at a time.
  const saved = useSolo(({ game }) => game !== null && inProgress(game));
  const abandon = useSolo((solo) => solo.abandon);
  const saveError = useSolo((solo) => solo.saveError);
  const retrySave = useSolo((solo) => solo.retrySave);
  const [offer, setOffer] = useState(shouldOfferTutorial);
  const dismiss = (decision: 'started' | 'skipped') => {
    dismissTutorialOffer(decision);
    setOffer(false);
  };
  const startTutorial = () => {
    if (offer) dismiss('started');
    router.push('/tutorial');
  };

  const confirmAbandon = () =>
    Alert.alert(t('home.abandonTitle'), t('home.abandonMessage'), [
      { text: t('home.keep'), style: 'cancel' },
      { text: t('home.abandon'), style: 'destructive', onPress: abandon },
    ]);

  const [loaded] = useFonts({ AtlasBold: require('../../assets/home/Bold.ttf') });
  return (
    <SafeAreaView style={styles.screen}>
      <Image source={require('../../assets/home/globe.webp')} style={styles.globe} resizeMode="cover" />
      <ScrollView contentContainerStyle={styles.home}>
        <Settings label={t('settings.title')} onPress={() => router.push('/settings')} />
        <Image source={require('../../assets/home/atlas.webp')} style={styles.logo}
          accessible accessibilityRole="header" accessibilityLabel="Atlas" resizeMode="contain" />
        <Text style={styles.tagline}>{t('home.tagline')}</Text>
        <Image source={require('../../assets/home/cities.webp')} resizeMode="contain"
          style={[styles.cities, (offer || saveError || saved) && styles.compact]} />
        <View style={styles.actions}>
          {offer && (
            <View style={styles.notice}>
              <Text style={styles.intro}>{t('tutorial.offer')}</Text>
              <IntroAction label={t('tutorial.start')} onPress={startTutorial} />
              <IntroAction quiet label={t('tutorial.skip')} onPress={() => dismiss('skipped')} />
            </View>
          )}
          {saveError && <View style={styles.notice}><SaveStatus error={saveError} retry={retrySave} /></View>}
          <Ticket mode="solo" bold={loaded} label={saved ? t('home.resume') : t('home.solo')}
            onPress={() => router.push(saved ? '/solo/table' : '/solo/new')} />
          <Ticket mode="online" bold={loaded} label={t('home.online')} onPress={() => router.push('/online')} />
          <View style={styles.footer}>
            {!offer && <Link icon="tutorial" label={t('tutorial.replay')} onPress={startTutorial} />}
            {!offer && <View style={styles.divider} />}
            <RulesButton trigger={Link} />
          </View>
          {saved && <Link label={t('home.abandonSolo')} onPress={confirmAbandon} icon="abandon" />}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const icons = {
  settings: require('../../assets/home/settings.webp'),
  solo: require('../../assets/home/solo.webp'),
  online: require('../../assets/home/online.webp'),
  tutorial: require('../../assets/home/tutorial.webp'),
  rules: require('../../assets/home/rules.webp'),
};
type Action = { label: string; onPress: () => void };

function IntroAction({ label, onPress, quiet }: Action & { quiet?: boolean }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress}
      style={({ pressed }) => [styles.choice, !quiet && styles.start, pressed && styles.pressed]}>
      <Text style={styles.choiceText}>{label}</Text>
    </Pressable>
  );
}

function Settings({ label, onPress }: Action) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress}
      style={({ pressed }) => [styles.settings, pressed && styles.pressed]}>
      <Image source={icons.settings} style={styles.icon} />
    </Pressable>
  );
}

function Ticket({ label, onPress, mode, bold }: Action & { mode: 'solo' | 'online'; bold: boolean }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress}
      style={({ pressed }) => [styles.ticket, styles[mode], pressed && styles.pressed]}>
      <Image source={icons[mode]} resizeMode="contain" style={styles.icon} />
      <View style={styles.tear} />
      <Text style={[styles.label, bold ? styles.bold : styles.fallback]}>{label}</Text>
      <View style={styles.arrow} />
    </Pressable>
  );
}

function Link({ label, onPress, icon = 'rules' }: Action & { icon?: 'rules' | 'tutorial' | 'abandon' }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress}
      style={({ pressed }) => [styles.link, pressed && styles.pressed]}>
      {icon !== 'abandon' && <Image source={icons[icon]} resizeMode="contain" style={styles.small} />}
      <Text style={styles.caption}>{label}</Text>
    </Pressable>
  );
}

const cream = '#ffefd2';
const ink = '#10323b';
const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#0a373d' },
  globe: { position: 'absolute', width: '100%', height: '100%' },
  home: { flexGrow: 1, width: '100%', maxWidth: 480, alignSelf: 'center', alignItems: 'center', justifyContent: 'center', paddingBottom: 16 },
  settings: { alignSelf: 'flex-end', width: 48, height: 48, marginRight: '5%', justifyContent: 'center', alignItems: 'center' },
  logo: { width: '78%', height: 'auto', aspectRatio: 4.5 },
  tagline: { color: cream, textAlign: 'center', marginTop: 14, marginHorizontal: 20, fontSize: 17, fontWeight: '500' },
  cities: { width: '100%', height: 'auto', aspectRatio: 1080 / 930, marginVertical: 8 },
  compact: { width: '48%' },
  actions: { width: '83%', gap: 16 },
  notice: { backgroundColor: cream, borderRadius: 12, padding: 12, gap: 8 },
  choice: { minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 8 },
  start: { backgroundColor: '#ffc453' },
  choiceText: { color: ink, fontWeight: '700', fontSize: 16 },
  intro: { color: ink, fontSize: 16 },
  ticket: { flexDirection: 'row', alignItems: 'center', minHeight: 62, paddingHorizontal: '6%', paddingVertical: 9, gap: 12, borderRadius: 12, borderBottomWidth: 3 },
  solo: { backgroundColor: '#ffc453', borderBottomColor: '#be7021' },
  online: { backgroundColor: cream, borderBottomColor: '#b39870' },
  pressed: { opacity: 0.72, transform: [{ translateY: 2 }] },
  icon: { width: 26, height: 26 },
  tear: { height: 42, borderWidth: 1, borderStyle: 'dashed', borderColor: '#10323b44' },
  label: { flex: 1, color: ink, fontSize: 21 },
  bold: { fontFamily: 'AtlasBold' },
  fallback: { fontWeight: '800' },
  arrow: { width: 12, height: 12, borderTopWidth: 3, borderRightWidth: 3, borderColor: ink, transform: [{ rotate: '45deg' }] },
  footer: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-evenly', marginTop: 8, gap: 12 },
  link: { flexShrink: 1, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 10, minHeight: 48 },
  small: { width: 19, height: 19 },
  caption: { flexShrink: 1, color: cream, fontSize: 16, fontWeight: '700', textAlign: 'center' },
  divider: { height: 20, width: 1, backgroundColor: '#67827b' },
});