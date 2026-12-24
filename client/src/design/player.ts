import { useSyncExternalStore } from "react";
import { byId } from "./fixtures";

/**
 * Simulated player for the design exploration. It does NOT touch the app's shared audio
 * controller. It models the states every concept must design for: live, archive, loading,
 * offline, unavailable, plus seek and volume. State lives at module level so it survives
 * navigation between views, which is how "browse the archive without losing playback" is shown.
 *
 * Force a state with ?player=loading|offline|unavailable|live|archive for reviews/screenshots.
 */
export type PlayerStatus = "idle" | "loading" | "playing" | "paused" | "offline" | "unavailable";

export interface PlayerState {
  mode: "live" | "archive";
  status: PlayerStatus;
  recordingId: string | null;
  position: number;
  duration: number;
  volume: number;
  muted: boolean;
}

const forced = () =>
  typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("player");

function initial(): PlayerState {
  const f = forced();
  const base: PlayerState = { mode: "live", status: "idle", recordingId: null, position: 0, duration: 0, volume: 0.8, muted: false };
  if (f === "offline") return { ...base, status: "offline" };
  if (f === "unavailable") return { ...base, status: "unavailable" };
  if (f === "loading") return { ...base, status: "loading" };
  if (f === "live") return { ...base, status: "playing" };
  if (f === "archive") {
    const r = byId("003") ?? byId("001")!;
    return { ...base, mode: "archive", status: "playing", recordingId: r.id, position: 14 * 60 + 22, duration: r.durationSec };
  }
  return base;
}

let state: PlayerState = initial();
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | null = null;
let pending: ReturnType<typeof setTimeout> | null = null;

const emit = () => listeners.forEach(l => l());
const set = (p: Partial<PlayerState>) => {
  state = { ...state, ...p };
  syncAudio(p);
  syncTimer();
  emit();
};

// A supplied mix file plays for real; everything else stays simulated.
let audio: HTMLAudioElement | null = null;
const audioSrc = () => (state.mode === "archive" && state.recordingId ? byId(state.recordingId)?.audioUrl : undefined);

function syncAudio(changed: Partial<PlayerState>) {
  const src = audioSrc();
  if (!src) return audio?.pause();
  if (!audio) {
    audio = new Audio();
    audio.ontimeupdate = () => { if (audioSrc()) { state = { ...state, position: Math.floor(audio!.currentTime) }; emit(); } };
    audio.onloadedmetadata = () => { if (audioSrc()) { state = { ...state, duration: Math.floor(audio!.duration) }; emit(); } };
    audio.onended = () => set({ status: "paused" });
  }
  if (audio.getAttribute("src") !== src) audio.src = src;
  if (changed.position !== undefined && Math.abs(audio.currentTime - changed.position) > 1) audio.currentTime = changed.position;
  audio.volume = state.volume;
  audio.muted = state.muted;
  if (state.status === "playing") audio.play().catch(() => { state = { ...state, status: "paused" }; emit(); });
  else audio.pause();
}

function syncTimer() {
  const need = state.status === "playing" && state.mode === "archive" && !audioSrc();
  if (need && !timer) {
    timer = setInterval(() => {
      if (state.position >= state.duration) return set({ status: "paused", position: state.duration });
      state = { ...state, position: state.position + 1 };
      emit();
    }, 1000);
  } else if (!need && timer) {
    clearInterval(timer);
    timer = null;
  }
}
syncTimer();

const connect = (next: Partial<PlayerState>) => {
  if (pending) clearTimeout(pending);
  const f = forced();
  if (next.mode === "live" && f === "offline") return set({ ...next, status: "offline" });
  if (next.mode === "live" && f === "unavailable") return set({ ...next, status: "unavailable" });
  set({ ...next, status: "loading" });
  if (f === "loading") return; // stay in the loading state for review
  pending = setTimeout(() => set({ status: "playing" }), 700);
};

export const player = {
  playLive: () => connect({ mode: "live", recordingId: null, position: 0, duration: 0 }),
  playRecording: (id: string) => {
    const r = byId(id);
    if (!r) return;
    if (state.mode === "archive" && state.recordingId === id) {
      return state.status === "playing" ? set({ status: "paused" }) : set({ status: "playing" });
    }
    connect({ mode: "archive", recordingId: id, position: 0, duration: r.durationSec });
  },
  toggle: () => {
    if (state.status === "playing") return set({ status: "paused" });
    if (state.status === "paused") return set({ status: "playing" });
    if (state.mode === "archive" && state.recordingId) return set({ status: "playing" });
    return player.playLive();
  },
  retry: () => player.playLive(),
  goLive: () => player.playLive(),
  seek: (sec: number) => state.mode === "archive" && set({ position: Math.max(0, Math.min(sec, state.duration)) }),
  setVolume: (v: number) => set({ volume: Math.max(0, Math.min(1, v)), muted: false }),
  toggleMute: () => set({ muted: !state.muted }),
};

export function usePlayer(): PlayerState {
  return useSyncExternalStore(
    cb => { listeners.add(cb); return () => listeners.delete(cb); },
    () => state,
    () => state,
  );
}
