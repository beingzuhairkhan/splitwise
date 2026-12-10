import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';
import * as FileSystem from 'expo-file-system';
import { Audio } from 'expo-av';
import { api, upload } from '../../src/api';
import { useSounds } from '../../src/useSounds';
import { colors, radius, spacing } from '../../src/theme';
import { FadeInView } from '../../src/FadeInView';

type EditableItem = {
  id: string;
  name: string;
  quantity: string;
  unitPrice: string;
  totalPrice: string;
  confidence?: number | null;
  uncertain?: boolean;
  assignedParticipantIds: string[];
  excludedParticipantIds: string[];
};

type AssignmentPreview = {
  previewId: string;
  version: number;
  assignments: Array<{ itemId: string; participantIds: string[]; excludedParticipantIds: string[] }>;
  ambiguous: Array<{ itemName: string; reason: string; candidateItemIds: string[] }>;
  clarificationQuestion: string | null;
  participants: Array<{ id: string; name: string }>;
  itemChoices: Array<{ itemName: string; items: Array<{ id: string; name: string }> }>;
};

const money = (paise: number | null | undefined) => paise == null ? '' : (paise / 100).toFixed(2);
const toPaise = (value: string) => {
  if (!/^\d+(\.\d{1,2})?$/.test(value.trim())) throw new Error('Enter a valid amount with up to 2 decimal places');
  return Math.round(Number(value) * 100);
};
const makeId = () => `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;

function itemFromServer(item: any): EditableItem {
  return {
    id: item.id,
    name: item.name || '',
    quantity: String(item.quantity ?? 1),
    unitPrice: money(item.unitPricePaise),
    totalPrice: money(item.totalPricePaise),
    confidence: item.confidence,
    uncertain: item.uncertain,
    assignedParticipantIds: item.assignedParticipantIds || [],
    excludedParticipantIds: item.excludedParticipantIds || [],
  };
}

export default function BillScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const [bill, setBill] = useState<any>(null);
  const [participantName, setParticipantName] = useState('');
  const [instruction, setInstruction] = useState('');
  const [items, setItems] = useState<EditableItem[]>([]);
  const [totals, setTotals] = useState({ subtotal: '', tax: '', serviceCharge: '', tip: '', discount: '', finalTotal: '' });
  const [jobId, setJobId] = useState<string | null>(null);
  const [jobState, setJobState] = useState('');
  const [preview, setPreview] = useState<AssignmentPreview | null>(null);
  const [clarified, setClarified] = useState<Record<string, string[]>>({});
  const [selectedAmbiguousItems, setSelectedAmbiguousItems] = useState<Record<string, string>>({});
  const [clarificationsApplied, setClarificationsApplied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [recording, setRecording] = useState<Audio.Recording | null>(null);
  const [error, setError] = useState('');
  const [draftReady, setDraftReady] = useState(false);
  const [hasPendingUpload, setHasPendingUpload] = useState(false);
  const [resumeUploadAttempt, setResumeUploadAttempt] = useState(0);
  const { muted, toggleMuted, playTap, playSettled, soundError } = useSounds();
  const dirty = useRef(false);
  const pollInFlight = useRef(false);
  const recordingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const recordingRef = useRef<Audio.Recording | null>(null);
  const uploadResumeInFlight = useRef(false);
  const draftKey = `snap-and-split:draft:${id}`;

  const refreshBill = useCallback(async () => {
    const updated = await api(`/bills/${id}`);
    setBill(updated);
    setJobId(updated.latestReceiptJobId || null);
    setJobState(updated.receiptState || '');
    if (!dirty.current) {
      setItems((updated.items || []).map(itemFromServer));
      setTotals({
        subtotal: money(updated.subtotalPaise),
        tax: money(updated.taxPaise),
        serviceCharge: money(updated.serviceChargePaise),
        tip: money(updated.tipPaise),
        discount: money(updated.discountPaise),
        finalTotal: money(updated.finalTotalPaise),
      });
    }
    return updated;
  }, [id]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [updated, saved] = await Promise.all([
          api(`/bills/${id}`),
          AsyncStorage.getItem(draftKey),
        ]);
        if (!active) return;
        setBill(updated);
        setJobId(updated.latestReceiptJobId || null);
        setJobState(updated.receiptState || '');
        if (saved) {
          const draft = JSON.parse(saved);
          setItems(draft.items || (updated.items || []).map(itemFromServer));
          setTotals(draft.totals || {
            subtotal: money(updated.subtotalPaise),
            tax: money(updated.taxPaise),
            serviceCharge: money(updated.serviceChargePaise),
            tip: money(updated.tipPaise),
            discount: money(updated.discountPaise),
            finalTotal: money(updated.finalTotalPaise),
          });
          setInstruction(draft.instruction || '');
          setPreview(draft.preview || null);
          setClarified(draft.clarified || {});
          setSelectedAmbiguousItems(draft.selectedAmbiguousItems || {});
          setClarificationsApplied(Boolean(draft.clarificationsApplied));
          dirty.current = Boolean(draft.dirty);
        } else {
          setItems((updated.items || []).map(itemFromServer));
          setTotals({
            subtotal: money(updated.subtotalPaise),
            tax: money(updated.taxPaise),
            serviceCharge: money(updated.serviceChargePaise),
            tip: money(updated.tipPaise),
            discount: money(updated.discountPaise),
            finalTotal: money(updated.finalTotalPaise),
          });
        }
      } catch (e: any) {
        if (active) setError(e.message);
      } finally {
        if (active) setDraftReady(true);
      }
    })();
    return () => { active = false; };
  }, [draftKey, id]);

  useEffect(() => {
    if (!draftReady) return;
    const timer = setTimeout(() => {
      AsyncStorage.setItem(draftKey, JSON.stringify({
        items,
        totals,
        instruction,
        preview,
        clarified,
        selectedAmbiguousItems,
        clarificationsApplied,
        dirty: dirty.current,
      }))
        .catch((e) => setError(`Could not save local draft: ${e.message}`));
    }, 350);
    return () => clearTimeout(timer);
  }, [clarified, clarificationsApplied, draftKey, draftReady, instruction, items, preview, selectedAmbiguousItems, totals]);

  useEffect(() => {
    if (!jobId || !['PENDING', 'PROCESSING'].includes(jobState)) return;
    const timer = setInterval(async () => {
      if (pollInFlight.current) return;
      pollInFlight.current = true;
      try {
        const status = await api(`/receipts/jobs/${jobId}`);
        setJobState(status.state);
        if (status.state === 'COMPLETED') {
          console.info('[receipt-extraction] completed');
          await refreshBill();
          setError('');
        } else if (status.state === 'FAILED') {
          console.error('[receipt-extraction] failed', { reason: status.errorReason || 'No failure reason returned' });
          setError(status.errorReason || 'Receipt processing failed. Retry or add items manually.');
        }
      } catch (e: any) {
        setError(`Could not check receipt status: ${e.message}`);
      } finally {
        pollInFlight.current = false;
      }
    }, 2500);
    return () => clearInterval(timer);
  }, [jobId, jobState, refreshBill]);

  useEffect(() => () => {
    if (recordingTimer.current) clearTimeout(recordingTimer.current);
    if (recordingRef.current) void recordingRef.current.stopAndUnloadAsync().catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!bill || uploadResumeInFlight.current) return;
    uploadResumeInFlight.current = true;
    void (async () => {
      try {
        const raw = await AsyncStorage.getItem(`${draftKey}:upload`);
        if (!raw) return;
        setHasPendingUpload(true);
        const pending = JSON.parse(raw);
        const info = await FileSystem.getInfoAsync(pending.uri);
        if (!info.exists) {
          console.error('[receipt-upload] saved image is missing');
          setError('A saved receipt upload needs attention. Select the receipt image again to retry.');
          return;
        }
        setBusy(true);
        console.info('[receipt-upload] resuming saved JPEG');
        const form = new FormData();
        form.append('receipt', { uri: pending.uri, name: pending.name, type: pending.type } as any);
        const job = await upload(`/receipts/${id}/upload`, form, pending.key);
        console.info('[receipt-upload] resumed upload accepted', { state: job.state });
        await AsyncStorage.removeItem(`${draftKey}:upload`);
        await FileSystem.deleteAsync(pending.uri, { idempotent: true });
        setHasPendingUpload(false);
        setJobId(job.id);
        setJobState(job.state);
        await refreshBill();
      } catch (e: any) {
        console.error('[receipt-upload] resume failed', { name: e?.name, message: e?.message });
        setError(`Saved receipt upload will retry when you reconnect: ${e.message}`);
      } finally {
        setBusy(false);
        uploadResumeInFlight.current = false;
      }
    })();
  }, [bill, draftKey, id, refreshBill, resumeUploadAttempt]);

  function changeItem(itemId: string, patch: Partial<EditableItem>) {
    dirty.current = true;
    setItems((current) => current.map((item) => item.id === itemId
      ? { ...item, ...patch, uncertain: false }
      : item));
  }

  async function saveEdits() {
    if (!bill) return;
    void playTap();
    setBusy(true);
    setError('');
    try {
      const saved = await api(`/bills/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          version: bill.version,
          items: items.map((item) => {
            const quantity = Number(item.quantity);
            if (!Number.isFinite(quantity) || quantity <= 0) throw new Error(`Invalid quantity for ${item.name}`);
            return {
              id: item.id,
              name: item.name.trim(),
              quantity,
              unitPricePaise: toPaise(item.unitPrice),
              totalPricePaise: toPaise(item.totalPrice),
              confidence: item.confidence ?? null,
              uncertain: Boolean(item.uncertain),
              assignedParticipantIds: item.assignedParticipantIds,
              excludedParticipantIds: item.excludedParticipantIds,
            };
          }),
          subtotalPaise: toPaise(totals.subtotal),
          taxPaise: toPaise(totals.tax),
          serviceChargePaise: toPaise(totals.serviceCharge),
          tipPaise: toPaise(totals.tip),
          discountPaise: toPaise(totals.discount),
          finalTotalPaise: toPaise(totals.finalTotal),
        }),
      });
      setBill(saved);
      dirty.current = false;
      Alert.alert('Saved', 'Receipt corrections are saved to this bill.');
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function addParticipant() {
    const name = participantName.trim();
    if (!name || !bill || busy) return;
    void playTap();
    await saveBillPatch({ participants: [...bill.participants, { id: `p-${makeId()}`, name, isCurrentUser: false }] });
    setParticipantName('');
  }

  async function addMe() {
    if (!bill || bill.participants.some((participant: any) => participant.isCurrentUser)) return;
    void playTap();
    setBusy(true);
    try {
      const user = await api('/auth/me');
      await saveBillPatch({ participants: [...bill.participants, { id: `p-${makeId()}`, name: user.name, isCurrentUser: true }] });
    } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  }

  async function removeParticipant(participantId: string) {
    if (!bill || bill.status === 'FINAL') return;
    void playTap();
    const participants = bill.participants.filter((participant: any) => participant.id !== participantId);
    const nextItems = (bill.items || []).map((item: any) => ({
      ...item,
      assignedParticipantIds: item.assignedParticipantIds.filter((id: string) => id !== participantId),
      excludedParticipantIds: item.excludedParticipantIds.filter((id: string) => id !== participantId),
    }));
    setHasPendingUpload(true);
    await saveBillPatch({ participants, items: nextItems });
  }

  async function saveBillPatch(patch: any) {
    setBusy(true);
    setError('');
    try {
      const updated = await api(`/bills/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ version: bill.version, ...patch }),
      });
      setBill(updated);
      if (!dirty.current) setItems((updated.items || []).map(itemFromServer));
    } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  }

  async function pickReceipt(useCamera: boolean) {
    if (busy) return;
    void playTap();
    const permission = useCamera
      ? await ImagePicker.requestCameraPermissionsAsync()
      : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      setError(`${useCamera ? 'Camera' : 'Photo library'} permission is required`);
      return;
    }
    const result = useCamera
      ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.8 })
      : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8 });
    if (result.canceled) return;
    const asset = result.assets[0];
    setBusy(true);
    setError('');
    let stage = 'normalize';
    try {
      const uploadKey = makeId();
      if (!FileSystem.documentDirectory) throw new Error('App document storage is unavailable');
      const actions = asset.width > 2000 ? [{ resize: { width: 2000 } }] : [];
      console.info('[receipt-upload] normalizing selected image', {
        mimeType: asset.mimeType || 'unknown',
        width: asset.width,
        height: asset.height,
      });
      const normalized = await ImageManipulator.manipulateAsync(asset.uri, actions, {
        compress: 0.82,
        format: ImageManipulator.SaveFormat.JPEG,
      });
      const fileName = `receipt-${uploadKey}.jpg`;
      const savedUri = `${FileSystem.documentDirectory}${fileName}`;
      stage = 'persist';
      await FileSystem.copyAsync({ from: normalized.uri, to: savedUri });
      await AsyncStorage.setItem(`${draftKey}:upload`, JSON.stringify({
        key: uploadKey,
        uri: savedUri,
        name: fileName,
        type: 'image/jpeg',
      }));
      stage = 'upload';
      console.info('[receipt-upload] sending normalized JPEG');
      const form = new FormData();
      form.append('receipt', {
        uri: savedUri,
        name: fileName,
        type: 'image/jpeg',
      } as any);
      const job = await upload(`/receipts/${id}/upload`, form, uploadKey);
      console.info('[receipt-upload] upload accepted', { state: job.state });
      await AsyncStorage.removeItem(`${draftKey}:upload`);
      await FileSystem.deleteAsync(savedUri, { idempotent: true });
      setHasPendingUpload(false);
      setJobId(job.id);
      setJobState(job.state);
      stage = 'refresh';
      await refreshBill();
    } catch (e: any) {
      console.error('[receipt-upload] failed', { stage, name: e?.name, message: e?.message });
      setError(`Upload failed; retry is safe: ${e.message}`);
    } finally {
      setBusy(false);
    }
  }

  async function retryReceipt() {
    if (!jobId) return;
    void playTap();
    setBusy(true);
    try {
      const job = await api(`/receipts/jobs/${jobId}/retry`, { method: 'POST' });
      setJobState(job.state);
      setError('');
    } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  }

  async function previewAssignments(text = instruction) {
    if (!text.trim()) return setError('Enter or record assignment instructions');
    if (dirty.current) return setError('Save receipt corrections before previewing assignments.');
    void playTap();
    setBusy(true);
    setError('');
    try {
      const result = await api(`/receipts/${id}/assign/preview`, {
        method: 'POST',
        body: JSON.stringify({ instruction: text }),
      });
      setPreview(result);
      setClarified({});
      setSelectedAmbiguousItems({});
      setClarificationsApplied(false);
      if (result.clarificationQuestion) setError('');
      else if (result.ambiguous.length) setError('Clarify each ambiguous item before confirming.');
    } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  }

  function clarify(itemId: string, participantId: string) {
    setClarified((current) => {
      const ids = current[itemId] || [];
      return {
        ...current,
        [itemId]: ids.includes(participantId)
          ? ids.filter((id) => id !== participantId)
          : [...ids, participantId],
      };
    });
  }

  function applyClarifications() {
    if (!preview) return;
    void playTap();
    const unresolved = preview.ambiguous.some((ambiguity, index) => {
      const selectedItemId = selectedAmbiguousItems[String(index)];
      return !selectedItemId || !(clarified[selectedItemId]?.length) ||
        !ambiguity.candidateItemIds.includes(selectedItemId);
    });
    if (unresolved) return setError('Select one matching item and at least one participant for every ambiguous line.');
    setClarificationsApplied(true);
    setError('');
  }

  async function confirmAssignments() {
    if (!preview || preview.clarificationQuestion ||
      (preview.ambiguous.length && !clarificationsApplied)) return;
    void playTap();
    setBusy(true);
    setError('');
    try {
      const updated = await api(`/receipts/${id}/assign/confirm`, {
        method: 'POST',
        body: JSON.stringify({
          version: preview.version,
          previewId: preview.previewId,
          clarifications: preview.ambiguous.map((_, index) => {
            const itemId = selectedAmbiguousItems[String(index)];
            return { itemId, participantIds: clarified[itemId] || [] };
          }),
        }),
      });
      setBill(updated);
      setItems((updated.items || []).map(itemFromServer));
      dirty.current = false;
      setPreview(null);
      setClarificationsApplied(false);
      Alert.alert('Assignments saved', 'Your confirmed assignments are now part of this bill.');
    } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  }

  async function stopAndTranscribe(audioRecording: Audio.Recording) {
    setBusy(true);
    if (recordingTimer.current) clearTimeout(recordingTimer.current);
    recordingTimer.current = null;
    try {
      await audioRecording.stopAndUnloadAsync();
      recordingRef.current = null;
      const uri = audioRecording.getURI();
      setRecording(null);
      if (!uri) throw new Error('Recording file was not created');
      const form = new FormData();
      form.append('audio', { uri, name: 'voice-note.m4a', type: 'audio/mp4' } as any);
      const result = await upload('/voice/transcribe', form);
      setInstruction(result.transcript);
      await previewAssignments(result.transcript);
    } catch (e: any) {
      setError(`Voice unavailable; type your instructions instead. ${e.message}`);
    } finally {
      setBusy(false);
    }
  }

  async function toggleRecording() {
    void playTap();
    if (recording) {
      await stopAndTranscribe(recording);
      return;
    }

    try {
      const permission = await Audio.requestPermissionsAsync();
      if (!permission.granted) throw new Error('Microphone permission is required');
      await Audio.setAudioModeAsync({ allowsRecordingIOS: true, playsInSilentModeIOS: true });
      const result = await Audio.Recording.createAsync(Audio.RecordingOptionsPresets.HIGH_QUALITY);
      recordingRef.current = result.recording;
      setRecording(result.recording);
      setError('Recording. Tap Stop within 30 seconds.');
      recordingTimer.current = setTimeout(() => {
        void result.recording.getStatusAsync().then((status) => {
          if (status.isRecording) void stopAndTranscribe(result.recording);
        });
      }, 29_000);
    } catch (e: any) { setError(`Could not start recording: ${e.message}`); }
  }

  async function calculate() {
    if (busy) return;
    if (dirty.current) return setError('Save receipt corrections before calculating.');
    void playTap();
    setBusy(true);
    setError('');
    try {
      const result = await api(`/bills/${id}/calculate`, { method: 'POST' });
      setBill((current: any) => ({ ...current, finalShares: result, status: 'FINAL' }));
    } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  }

  async function share() {
    const shares = bill?.finalShares?.participants;
    if (!shares) return setError('Calculate the bill before sharing');
    const text = `${bill.title}\nTotal: ₹${(bill.finalShares.reconciliation.finalTotalPaise / 100).toFixed(2)}\n\n` +
      shares.map((participant: any) =>
        `${participant.name}: ₹${(participant.amountPaise / 100).toFixed(2)}\n` +
        participant.breakdown.map((line: any) =>
          `  ${line.name}: ₹${(line.amountPaise / 100).toFixed(2)}`,
        ).join('\n'),
      ).join('\n\n');
    void playTap();
    await Share.share({ message: text });
  }

  async function setParticipantSettled(participantId: string, settled: boolean) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const updated = await api(`/bills/${id}/participants/${encodeURIComponent(participantId)}/settled`, {
        method: 'POST',
        body: JSON.stringify({ settled }),
      });
      setBill(updated);
      if (settled) void playSettled();
      else void playTap();
    } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  }

  async function logout() {
    try { await api('/auth/logout', { method: 'POST', body: JSON.stringify({}) }); } catch { /* clear local session regardless */ }
    const { clearTokens } = await import('../../src/api');
    await clearTokens();
    router.replace('/auth');
  }

  if (!bill) return <View style={styles.center}>{busy ? <ActivityIndicator /> : <Text>{error || 'Loading bill...'}</Text>}</View>;

  const canEdit = bill.status !== 'FINAL';
  const canEditReceipt = canEdit && !['PENDING', 'PROCESSING'].includes(bill.receiptState);
  return (
    <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
      <FadeInView>
      <View style={styles.header}>
        <Text style={styles.title}>{bill.title}</Text>
        <Pressable onPress={() => { void toggleMuted(); }}><Text style={styles.link}>{muted ? 'Sound off' : 'Sound on'}</Text></Pressable>
        <Pressable onPress={logout}><Text style={styles.link}>Log out</Text></Pressable>
      </View>
      <Text style={styles.section}>People</Text>
      {bill.participants?.map((participant: any) => (
        <View key={participant.id} style={styles.row}>
          <Text style={styles.person}>{participant.name}{participant.isCurrentUser ? ' (you)' : ''}</Text>
          {canEdit ? <Pressable onPress={() => removeParticipant(participant.id)}><Text style={styles.remove}>Remove</Text></Pressable> : null}
        </View>
      ))}
      {canEdit ? (
        <>
          <View style={styles.inline}>
            <TextInput style={[styles.input, { flex: 1 }]} value={participantName} onChangeText={setParticipantName} placeholder="Friend's name" />
            <Pressable disabled={busy} style={styles.smallButton} onPress={addParticipant}><Text style={styles.white}>Add</Text></Pressable>
          </View>
          {!bill.participants?.some((participant: any) => participant.isCurrentUser)
            ? <Pressable style={styles.outlineButton} onPress={addMe}><Text style={styles.primary}>Add me to this split</Text></Pressable>
            : null}
        </>
      ) : null}
      {hasPendingUpload ? (
        <Pressable disabled={busy} style={styles.outlineButton} onPress={() => setResumeUploadAttempt((current) => current + 1)}>
          <Text style={styles.primary}>Retry saved receipt upload</Text>
        </Pressable>
      ) : null}

      <Text style={styles.section}>Receipt</Text>
      {canEdit ? <View style={styles.inline}>
        <Pressable disabled={busy} style={styles.button} onPress={() => pickReceipt(true)}><Text style={styles.white}>Take photo</Text></Pressable>
        <Pressable disabled={busy} style={[styles.button, styles.secondary]} onPress={() => pickReceipt(false)}><Text style={styles.primary}>Choose photo</Text></Pressable>
      </View> : null}
      {bill.receiptState && bill.receiptState !== 'NONE' ? (
        <View style={styles.statusCard}>
          <Text style={styles.itemName}>Receipt: {jobState || bill.receiptState.toLowerCase()}</Text>
          {jobState === 'FAILED' || bill.receiptState === 'FAILED'
            ? <Pressable style={styles.linkButton} onPress={retryReceipt}><Text style={styles.primary}>Retry processing</Text></Pressable>
            : null}
        </View>
      ) : null}
      {bill.extraction?.warnings?.map((warning: string, index: number) => (
        <Text key={`receipt-warning-${index}`} style={styles.warning}>{warning}</Text>
      ))}

      {canEditReceipt ? (
        <>
          <Text style={styles.section}>Review and correct items</Text>
          {items.map((item) => (
            <View key={item.id} style={styles.card}>
              <TextInput style={styles.input} value={item.name} onChangeText={(name) => changeItem(item.id, { name })} placeholder="Item name" />
              <View style={styles.inline}>
                <TextInput style={[styles.input, styles.flex]} value={item.quantity} onChangeText={(quantity) => changeItem(item.id, { quantity })} keyboardType="decimal-pad" placeholder="Qty" />
                <TextInput style={[styles.input, styles.flex]} value={item.unitPrice} onChangeText={(unitPrice) => changeItem(item.id, { unitPrice })} keyboardType="decimal-pad" placeholder="Unit ₹" />
                <TextInput style={[styles.input, styles.flex]} value={item.totalPrice} onChangeText={(totalPrice) => changeItem(item.id, { totalPrice })} keyboardType="decimal-pad" placeholder="Total ₹" />
              </View>
              {item.uncertain ? <Text style={styles.warning}>Needs manual review</Text> : null}
              <Pressable onPress={() => { dirty.current = true; setItems((current) => current.filter((entry) => entry.id !== item.id)); }}>
                <Text style={styles.remove}>Delete item</Text>
              </Pressable>
            </View>
          ))}
          <Pressable style={styles.outlineButton} onPress={() => {
            dirty.current = true;
            setItems((current) => [...current, {
              id: `manual-${makeId()}`, name: '', quantity: '1', unitPrice: '', totalPrice: '',
              confidence: null, uncertain: false, assignedParticipantIds: [], excludedParticipantIds: [],
            }]);
          }}><Text style={styles.primary}>+ Add item manually</Text></Pressable>
          <Text style={styles.section}>Receipt totals</Text>
          {([
            ['subtotal', 'Subtotal ₹'],
            ['tax', 'Tax ₹'],
            ['serviceCharge', 'Service charge ₹'],
            ['tip', 'Tip ₹'],
            ['discount', 'Discount ₹'],
            ['finalTotal', 'Final total ₹'],
          ] as const).map(([field, label]) => (
            <View key={field} style={styles.totalRow}>
              <Text style={styles.muted}>{label}</Text>
              <TextInput
                style={[styles.input, styles.moneyInput]}
                value={totals[field]}
                keyboardType="decimal-pad"
                onChangeText={(value) => { dirty.current = true; setTotals((current) => ({ ...current, [field]: value })); }}
                placeholder="0.00"
              />
            </View>
          ))}
          <Pressable disabled={busy} style={styles.buttonFull} onPress={saveEdits}>
            {busy ? <ActivityIndicator color={colors.surface} /> : <Text style={styles.white}>Save receipt corrections</Text>}
          </Pressable>
        </>
      ) : (
        <View style={styles.card}>
          <Text style={styles.itemName}>Receipt totals</Text>
          <Text style={styles.muted}>Subtotal ₹{money(bill.subtotalPaise)} · Tax ₹{money(bill.taxPaise)} · Service ₹{money(bill.serviceChargePaise)} · Tip ₹{money(bill.tipPaise)}</Text>
          <Text style={styles.itemName}>Final ₹{money(bill.finalTotalPaise)}</Text>
        </View>
      )}

      <Text style={styles.section}>Assign items</Text>
      <Text style={styles.muted}>Tell the AI who shared which items. It will ask when it is unsure.</Text>
      <TextInput style={[styles.input, styles.multiline]} value={instruction} onChangeText={setInstruction} placeholder="e.g. Priya and I shared the pizza" multiline editable={canEdit} />
      {canEditReceipt ? <>
        <View style={styles.inline}>
          <Pressable disabled={busy || Boolean(recording)} style={[styles.button, styles.secondary]} onPress={() => toggleRecording()}>
            <Text style={styles.primary}>Record voice</Text>
          </Pressable>
          <Pressable disabled={busy || !recording} style={styles.button} onPress={() => toggleRecording()}>
            <Text style={styles.white}>{recording ? 'Stop & transcribe' : 'Voice stopped'}</Text>
          </Pressable>
        </View>
        <Pressable disabled={busy} style={styles.buttonFull} onPress={() => previewAssignments()}>
          {busy ? <ActivityIndicator color={colors.surface} /> : <Text style={styles.white}>Ask AI to split</Text>}
        </Pressable>
      </> : null}

      {preview ? (
        <View style={styles.preview}>
          <Text style={styles.itemName}>{preview.clarificationQuestion ? 'AI needs more detail' : 'Assignment preview'}</Text>
          {preview.clarificationQuestion
            ? <Text style={styles.warning}>{preview.clarificationQuestion}</Text>
            : null}
          {preview.assignments.map((assignment) => {
            const item = items.find((entry) => entry.id === assignment.itemId);
            const names = assignment.participantIds
              .map((participantId) => preview.participants.find((entry) => entry.id === participantId)?.name)
              .filter(Boolean).join(', ');
            return <Text key={assignment.itemId} style={styles.previewText}>{item?.name || assignment.itemId}: {names || 'Not assigned'}</Text>;
          })}
          {preview.ambiguous.map((entry, index) => {
            const choices = preview.itemChoices.find((choice) => choice.itemName.toLowerCase() === entry.itemName.toLowerCase())?.items || [];
            const selectedItemId = selectedAmbiguousItems[String(index)];
            return (
              <View key={`${entry.itemName}-${index}`} style={styles.ambiguity}>
                <Text style={styles.warning}>Clarify “{entry.itemName}”: {entry.reason}</Text>
                {choices.map((choice) => (
                  <View key={choice.id} style={styles.choice}>
                    <Text style={styles.itemName}>{choice.name}</Text>
                    <Pressable
                      style={styles.linkButton}
                      onPress={() => setSelectedAmbiguousItems((current) => ({ ...current, [String(index)]: choice.id }))}
                    ><Text style={selectedItemId === choice.id ? styles.selectedText : styles.primary}>
                      {selectedItemId === choice.id ? 'Selected item' : 'Choose this item'}
                    </Text></Pressable>
                    {selectedItemId === choice.id ? <View style={styles.inlineWrap}>
                      {preview.participants.map((participant) => {
                        const selected = clarified[choice.id]?.includes(participant.id);
                        return (
                          <Pressable
                            key={participant.id}
                            onPress={() => clarify(choice.id, participant.id)}
                            style={[styles.participantChip, selected && styles.selectedChip]}
                          ><Text style={selected ? styles.white : styles.muted}>{participant.name}</Text></Pressable>
                        );
                      })}
                    </View> : null}
                  </View>
                ))}
              </View>
            );
          })}
          {preview.ambiguous.length && !clarificationsApplied ? <Pressable style={styles.outlineButton} onPress={applyClarifications}><Text style={styles.primary}>Apply manual clarifications</Text></Pressable> : null}
          {preview.ambiguous.length && clarificationsApplied ? <Text style={styles.selectedText}>Clarifications ready to confirm</Text> : null}
          {(!preview.clarificationQuestion && (!preview.ambiguous.length || clarificationsApplied)) ? (
            <Pressable disabled={busy} style={[styles.buttonFull, styles.dark]} onPress={confirmAssignments}>
              <Text style={styles.white}>Confirm assignments</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {canEdit ? <Pressable disabled={busy} style={[styles.buttonFull, styles.dark]} onPress={calculate}><Text style={styles.white}>Calculate & reconcile</Text></Pressable> : null}
      {bill.finalShares?.participants?.map((participant: any) => (
        <View key={participant.id} style={styles.card}>
          <Text style={styles.itemName}>{participant.name}</Text>
          <Text style={styles.amount}>₹{(participant.amountPaise / 100).toFixed(2)}</Text>
          {participant.breakdown?.map((line: any, index: number) => (
            <Text key={`${line.itemId}-${index}`} style={styles.muted}>
              {line.name}: ₹{(line.amountPaise / 100).toFixed(2)}
            </Text>
          ))}
          <Pressable
            disabled={busy}
            style={styles.outlineButton}
            onPress={() => setParticipantSettled(
              participant.id,
              !bill.settledParticipantIds?.includes(participant.id),
            )}
          >
            <Text style={styles.primary}>
              {bill.settledParticipantIds?.includes(participant.id) ? 'Mark as unpaid' : 'Mark as settled'}
            </Text>
          </Pressable>
        </View>
      ))}
      {bill.finalShares?.reconciliation ? (
        <View style={styles.statusCard}>
          <Text style={styles.itemName}>Reconciled {bill.finalShares.reconciliation.reconciled ? '✓' : 'not yet'}</Text>
          <Text style={styles.muted}>Receipt total: ₹{money(bill.finalShares.reconciliation.finalTotalPaise)}</Text>
          <Text style={styles.muted}>Calculated total: ₹{money(bill.finalShares.reconciliation.calculatedTotalPaise)}</Text>
        </View>
      ) : null}
      {bill.finalShares ? <Pressable style={[styles.buttonFull, styles.share]} onPress={share}><Text style={styles.white}>Share breakdown</Text></Pressable> : null}
      {soundError ? <Text style={styles.muted}>{soundError}</Text> : null}
      {error ? <Text style={styles.error}>{error}</Text> : null}
      </FadeInView>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing.xl, gap: spacing.sm, backgroundColor: colors.background },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.sm },
  title: { flex: 1, fontSize: 26, fontWeight: '800', color: colors.text },
  section: { fontSize: 18, fontWeight: '800', color: colors.text, marginTop: spacing.md },
  row: { flexDirection: 'row', justifyContent: 'space-between', backgroundColor: colors.surface, borderRadius: radius.input, padding: spacing.md, borderWidth: 1, borderColor: colors.border },
  person: { color: colors.text, fontWeight: '600' },
  inline: { flexDirection: 'row', gap: spacing.sm, alignItems: 'center' },
  inlineWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: spacing.sm },
  input: { backgroundColor: colors.surface, borderRadius: radius.input, borderWidth: 1, borderColor: colors.border, padding: spacing.md, color: colors.text },
  flex: { flex: 1, minWidth: 68 },
  moneyInput: { width: 110, textAlign: 'right' },
  multiline: { minHeight: 80, textAlignVertical: 'top' },
  smallButton: { backgroundColor: colors.primary, borderRadius: radius.input, paddingHorizontal: spacing.lg, paddingVertical: 14 },
  button: { flex: 1, backgroundColor: colors.primary, borderRadius: radius.button, padding: 14, alignItems: 'center' },
  secondary: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.primary },
  outlineButton: { backgroundColor: colors.surface, borderRadius: radius.button, borderWidth: 1, borderColor: colors.primary, padding: 13, alignItems: 'center' },
  buttonFull: { backgroundColor: colors.primary, borderRadius: radius.button, padding: 14, alignItems: 'center', marginVertical: 4 },
  dark: { backgroundColor: colors.primaryDark },
  share: { backgroundColor: colors.success },
  white: { color: colors.surface, fontWeight: '800' },
  primary: { color: colors.primary, fontWeight: '700' },
  selectedText: { color: colors.success, fontWeight: '700' },
  link: { color: colors.primary, fontWeight: '700', paddingLeft: 8 },
  linkButton: { alignSelf: 'flex-start', paddingTop: 8 },
  remove: { color: colors.error, fontWeight: '700', paddingTop: 8 },
  card: { backgroundColor: colors.surface, borderRadius: radius.card, padding: 14, borderWidth: 1, borderColor: colors.border, gap: 8 },
  statusCard: { backgroundColor: colors.primaryTint, borderRadius: radius.card, padding: 14 },
  itemName: { fontSize: 16, fontWeight: '700', color: colors.text },
  muted: { color: colors.muted, marginTop: 3 },
  warning: { color: colors.secondary, marginTop: 4, fontWeight: '600' },
  amount: { color: colors.primary, fontSize: 18, fontWeight: '800', marginTop: 4 },
  totalRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  preview: { backgroundColor: colors.primaryTint, borderRadius: radius.card, padding: 14, gap: 8 },
  previewText: { color: colors.text },
  ambiguity: { backgroundColor: colors.secondaryTint, borderRadius: 10, padding: 10, gap: 6 },
  choice: { backgroundColor: colors.surface, padding: 10, borderRadius: 8 },
  participantChip: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.chip, paddingHorizontal: 10, paddingVertical: 6 },
  selectedChip: { backgroundColor: colors.primary, borderColor: colors.primary },
  error: { color: colors.error, textAlign: 'center', marginTop: spacing.sm },
});
