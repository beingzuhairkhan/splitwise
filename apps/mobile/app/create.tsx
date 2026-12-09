import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { api } from '../src/api';
import { useSounds } from '../src/useSounds';
import { colors, radius, spacing } from '../src/theme';
import { FadeInView } from '../src/FadeInView';

export default function CreateBill() {
  const router = useRouter();
  const [title, setTitle] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const { playTap } = useSounds();
  async function create() {
    if (!title.trim()) return setError('Enter a bill name');
    await playTap();
    setLoading(true); setError('');
    try {
      const bill = await api('/bills', { method: 'POST', body: JSON.stringify({ title: title.trim() }) });
      router.replace(`/bill/${bill._id}`);
    } catch (e: any) { setError(e.message); } finally { setLoading(false); }
  }
  return (
    <FadeInView style={styles.container}>
      <FadeInView delay={60}>
        <Text style={styles.label}>Bill name</Text>
        <TextInput style={styles.input} value={title} onChangeText={setTitle} placeholder="Dinner at Mario's" />
        {error ? <Text style={styles.error}>{error}</Text> : null}
        <Pressable disabled={loading} style={[styles.button, loading && styles.disabled]} onPress={create}>
          {loading ? <ActivityIndicator color={colors.surface} /> : <Text style={styles.buttonText}>Create split</Text>}
        </Pressable>
      </FadeInView>
    </FadeInView>
  );
}
const styles = StyleSheet.create({
  container: { flex: 1, padding: spacing.xl, backgroundColor: colors.background },
  label: { fontWeight: '700', color: colors.text, marginBottom: spacing.sm },
  input: { backgroundColor: colors.surface, borderRadius: radius.input, borderWidth: 1, borderColor: colors.border, padding: 14, fontSize: 16, color: colors.text },
  error: { color: colors.error, marginTop: spacing.md },
  button: { backgroundColor: colors.primary, borderRadius: radius.button, padding: spacing.lg, alignItems: 'center', marginTop: spacing.lg },
  disabled: { opacity: 0.6 },
  buttonText: { color: colors.surface, fontWeight: '800' },
});
