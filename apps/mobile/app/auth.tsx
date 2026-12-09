import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { api, saveTokens } from '../src/api';
import { useSounds } from '../src/useSounds';
import { colors, radius, spacing } from '../src/theme';
import { FadeInView } from '../src/FadeInView';

export default function AuthScreen() {
  const router = useRouter();
  const [registering, setRegistering] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const { playTap } = useSounds();

  async function submit() {
    await playTap();
    setBusy(true);
    setError('');
    try {
      const session = await api(registering ? '/auth/register' : '/auth/login', {
        method: 'POST',
        body: JSON.stringify(registering ? { name, email, password } : { email, password }),
      });
      await saveTokens(session);
      router.replace('/');
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <FadeInView style={styles.container}>
      <FadeInView delay={60}>
        <Text style={styles.brand}>Snap & Split</Text>
        <Text style={styles.title}>{registering ? 'Create your account' : 'Welcome back'}</Text>
        {registering ? <TextInput autoCapitalize="words" style={styles.input} placeholder="Your name" value={name} onChangeText={setName} /> : null}
        <TextInput autoCapitalize="none" keyboardType="email-address" style={styles.input} placeholder="Email" value={email} onChangeText={setEmail} />
        <TextInput secureTextEntry style={styles.input} placeholder="Password" value={password} onChangeText={setPassword} />
        {error ? <Text style={styles.error}>{error}</Text> : null}
        <Pressable disabled={busy} style={styles.button} onPress={submit}>
          {busy ? <ActivityIndicator color={colors.surface} /> : <Text style={styles.buttonText}>{registering ? 'Create account' : 'Log in'}</Text>}
        </Pressable>
        <Pressable onPress={() => setRegistering(!registering)}>
          <Text style={styles.link}>{registering ? 'Already registered? Log in' : 'New here? Create an account'}</Text>
        </Pressable>
      </FadeInView>
    </FadeInView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, justifyContent: 'center', padding: spacing.xl, gap: spacing.md, backgroundColor: colors.background },
  brand: { color: colors.primary, fontWeight: '800', fontSize: 16 },
  title: { color: colors.text, fontSize: 28, fontWeight: '800', marginBottom: spacing.sm },
  input: { backgroundColor: colors.surface, borderRadius: radius.input, borderWidth: 1, borderColor: colors.border, padding: 14, fontSize: 16, color: colors.text },
  button: { backgroundColor: colors.primary, borderRadius: radius.button, alignItems: 'center', padding: spacing.lg },
  buttonText: { color: colors.surface, fontWeight: '800' },
  link: { color: colors.primary, textAlign: 'center', padding: spacing.md, fontWeight: '700' },
  error: { color: colors.error },
});
