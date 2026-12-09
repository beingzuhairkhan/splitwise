import { useCallback, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { api } from '../src/api';
import { useSounds } from '../src/useSounds';
import { readTokens } from '../src/api';
import { colors, radius, spacing } from '../src/theme';
import { FadeInView } from '../src/FadeInView';

export default function Home() {
  const router = useRouter();
  const [bills, setBills] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const { playTap } = useSounds();
  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try { setBills(await api('/bills')); } catch (e: any) {
      setError(e.message);
      readTokens().then((tokens) => { if (!tokens) router.replace('/auth'); });
    } finally { setLoading(false); }
  }, [router]);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  useFocusEffect(useCallback(() => {
    let active = true;
    readTokens().then((tokens) => {
      if (active && !tokens) router.replace('/auth');
    });
    return () => { active = false; };
  }, [router]));
  return (
    <FadeInView style={styles.container}>
      <FadeInView delay={60}>
        <Text style={styles.heading}>Your splits</Text>
      </FadeInView>
      {loading ? <ActivityIndicator size="large" color={colors.primary} /> : error ? (
        <View style={styles.empty}><Text style={styles.error}>{error}</Text><Pressable onPress={load}><Text style={styles.link}>Retry</Text></Pressable></View>
      ) : (
        <FlatList
          data={bills}
          refreshControl={<RefreshControl refreshing={loading} onRefresh={load} />}
          keyExtractor={(item) => item._id}
          ListEmptyComponent={<View style={styles.empty}><Text style={styles.emptyTitle}>No bills yet</Text><Text style={styles.muted}>Create a split and add a receipt.</Text></View>}
          renderItem={({ item, index }) => (
            <FadeInView delay={Math.min(index * 60, 300)}>
            <Pressable style={styles.card} onPress={async () => { await playTap(); router.push(`/bill/${item._id}`); }}>
              <Text style={styles.cardTitle}>{item.title}</Text>
              <Text style={styles.muted}>{item.participants?.length || 0} participants · {item.status}</Text>
            </Pressable>
            </FadeInView>
          )}
        />
      )}
      <FadeInView delay={160}>
        <Pressable style={styles.button} onPress={async () => { await playTap(); router.push('/create'); }}><Text style={styles.buttonText}>+ New split</Text></Pressable>
      </FadeInView>
    </FadeInView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: spacing.xl, backgroundColor: colors.background },
  heading: { fontSize: 28, fontWeight: '800', color: colors.text, marginBottom: spacing.lg },
  card: { backgroundColor: colors.surface, borderRadius: radius.card, padding: 18, marginBottom: spacing.md, borderWidth: 1, borderColor: colors.border },
  cardTitle: { fontSize: 18, fontWeight: '700', color: colors.text },
  muted: { color: colors.muted, marginTop: 4 },
  empty: { alignItems: 'center', padding: spacing.xxl },
  emptyTitle: { fontSize: 18, fontWeight: '700', color: colors.text },
  error: { color: colors.error, textAlign: 'center' },
  link: { color: colors.primary, fontWeight: '700', marginTop: 8 },
  button: { backgroundColor: colors.primary, borderRadius: radius.button, padding: spacing.lg, alignItems: 'center' },
  buttonText: { color: colors.surface, fontSize: 16, fontWeight: '800' },
});
