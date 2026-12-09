import { useCallback, useEffect, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Audio } from 'expo-av';

const MUTED_KEY = 'snap-and-split:sounds-muted';
const sources = {
  tap: require('../assets/sounds/button-tap.mp3'),
  settled: require('../assets/sounds/bill-settled.mp3'),
};

export function useSounds() {
  const [muted, setMuted] = useState(false);
  const [soundError, setSoundError] = useState('');
  const activeSound = useRef<Audio.Sound | null>(null);

  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(MUTED_KEY).then((value) => {
      if (active) setMuted(value === 'true');
    }).catch((error: unknown) => {
      if (active) setSoundError(`Could not load sound preference: ${String(error)}`);
    });
    return () => {
      active = false;
    };
  }, []);

  const toggleMuted = useCallback(async () => {
    const next = !muted;
    setMuted(next);
    setSoundError('');
    try {
      await AsyncStorage.setItem(MUTED_KEY, String(next));
    } catch (error) {
      setSoundError(`Could not save sound preference: ${String(error)}`);
    }
  }, [muted]);

  const play = useCallback(async (kind: keyof typeof sources) => {
    if (muted) return;
    setSoundError('');
    try {
      await Audio.setAudioModeAsync({ allowsRecordingIOS: false, playsInSilentModeIOS: true });
      if (activeSound.current) {
        await activeSound.current.stopAsync();
        await activeSound.current.unloadAsync();
      }
      const { sound } = await Audio.Sound.createAsync(sources[kind], { volume: 0.4 });
      activeSound.current = sound;
      sound.setOnPlaybackStatusUpdate((status) => {
        if (status.isLoaded && status.didJustFinish) {
          if (activeSound.current === sound) activeSound.current = null;
          void sound.unloadAsync().catch((error: unknown) => console.warn('Sound cleanup failed', error));
        }
      });
      await sound.playAsync();
    } catch (error) {
      setSoundError(`Could not play sound: ${String(error)}`);
    }
  }, [muted]);

  const playTap = useCallback(() => play('tap'), [play]);
  const playSettled = useCallback(() => play('settled'), [play]);
  return { muted, toggleMuted, playTap, playSettled, soundError };
}
