"use client";

import { useEffect, useRef, useState } from "react";
import { Music, Pause, Play, Volume2, VolumeX, X } from "lucide-react";
import { updatePreferencesAction } from "@/app/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { AMBIENT_SOUNDS, AmbientPlayer, type AmbientId } from "@/lib/ambient";
import { cn } from "@/lib/utils";

const player: { current: AmbientPlayer | null } = { current: null };

/**
 * Ambience + optional Spotify embed. Always controlled by the individual listener and
 * never autoplays: sound starts only after the user presses play.
 */
export function MusicPlayer({ initialSound, initialVolume, initialSpotify }: { initialSound: string; initialVolume: number; initialSpotify: string | null }) {
  const [sound, setSound] = useState<AmbientId>((AMBIENT_SOUNDS.find((s) => s.id === initialSound)?.id ?? "rain") as AmbientId);
  const [playing, setPlaying] = useState(false);
  const [volume, setVolume] = useState(initialVolume);
  const [muted, setMuted] = useState(false);
  const [spotify, setSpotify] = useState(initialSpotify);
  const [spotifyDraft, setSpotifyDraft] = useState("");
  const toast = useToast();
  const saveTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    player.current ??= new AmbientPlayer();
    return () => {
      player.current?.stop();
    };
  }, []);

  const effective = muted ? 0 : volume;
  useEffect(() => {
    player.current?.setVolume(effective * 0.6);
  }, [effective]);

  const persist = (p: Parameters<typeof updatePreferencesAction>[0]) => {
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => void updatePreferencesAction(p), 600);
  };

  async function toggle(id: AmbientId = sound) {
    if (playing && id === sound) {
      player.current?.stop();
      setPlaying(false);
      return;
    }
    setSound(id);
    await player.current?.play(id, effective * 0.6);
    setPlaying(true);
    persist({ ambientSound: id });
  }

  return (
    <section aria-labelledby="music-title" className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 id="music-title" className="flex items-center gap-2 text-[15px] font-bold text-ink">
          <Music className="size-4 text-accent" /> Ambience
        </h2>
        <Button variant={playing ? "soft" : "secondary"} size="sm" onClick={() => toggle()} aria-label={playing ? "Pause ambience" : "Play ambience"}>
          {playing ? <Pause /> : <Play />} {playing ? "Pause" : "Play"}
        </Button>
      </div>
      <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Ambient sound">
        {AMBIENT_SOUNDS.map((s) => (
          <button
            key={s.id}
            role="radio"
            aria-checked={sound === s.id}
            onClick={() => toggle(s.id)}
            className={cn(
              "flex items-center gap-2 rounded-xl border px-3 py-2 text-left text-[13px] font-semibold transition-colors",
              sound === s.id ? "border-accent bg-accent-soft text-accent-strong" : "border-line text-ink-soft hover:border-line-strong",
            )}
          >
            <span aria-hidden>{s.emoji}</span>
            {s.label}
            {sound === s.id && playing && <span className="ml-auto size-1.5 animate-breathe rounded-full bg-accent" />}
          </button>
        ))}
      </div>
      <div className="flex items-center gap-2">
        <Button variant="ghost" size="icon-sm" onClick={() => setMuted((m) => !m)} aria-label={muted ? "Unmute" : "Mute"}>
          {muted || volume === 0 ? <VolumeX /> : <Volume2 />}
        </Button>
        <input
          type="range"
          min={0}
          max={1}
          step={0.01}
          value={volume}
          aria-label="Volume"
          onChange={(e) => {
            const v = Number(e.target.value);
            setVolume(v);
            setMuted(false);
            persist({ ambientVolume: v });
          }}
          className="h-1.5 flex-1 cursor-pointer accent-[var(--accent)]"
        />
      </div>

      <div className="border-t border-line pt-4">
        <p className="mb-2 text-[13px] font-semibold text-ink-soft">Spotify</p>
        {spotify ? (
          <div className="relative">
            <iframe
              title="Spotify player"
              src={`https://open.spotify.com/embed/${spotify}?utm_source=generator&theme=0`}
              className="h-[152px] w-full rounded-xl border-0"
              allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
              loading="lazy"
            />
            <button
              onClick={async () => {
                setSpotify(null);
                await updatePreferencesAction({ spotifyUrl: null });
              }}
              className="absolute -top-2 -right-2 grid size-6 place-items-center rounded-full border border-line bg-surface text-muted shadow-soft-sm hover:text-ink"
              aria-label="Remove Spotify player"
            >
              <X className="size-3" />
            </button>
          </div>
        ) : (
          <form
            className="flex gap-2"
            onSubmit={async (e) => {
              e.preventDefault();
              const res = await updatePreferencesAction({ spotifyUrl: spotifyDraft });
              if (!res.ok) return toast(res.error, "error");
              const m = spotifyDraft.match(/(playlist|album|track|episode|show)\/([A-Za-z0-9]+)/);
              if (m) setSpotify(`${m[1]}/${m[2]}`);
              setSpotifyDraft("");
            }}
          >
            <Input value={spotifyDraft} onChange={(e) => setSpotifyDraft(e.target.value)} placeholder="Paste a Spotify playlist link" aria-label="Spotify link" className="h-9 text-[13px]" />
            <Button type="submit" size="sm" variant="secondary" disabled={!spotifyDraft.trim()}>
              Add
            </Button>
          </form>
        )}
        <p className="mt-2 text-[11px] leading-relaxed text-muted">Uses Spotify&apos;s official embed. Playback is only on your device.</p>
      </div>
    </section>
  );
}
