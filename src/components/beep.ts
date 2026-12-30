const TOO_LATE_MS = 1000

let context: AudioContext | undefined

async function resumeAudio(): Promise<AudioContext> {
  context ??= new AudioContext()
  await context.resume()
  return context
}

/** Browsers allow sound only after a tap, so call this from a tap handler. */
export async function unlockBeep(): Promise<void> {
  try {
    await resumeAudio()
  } catch {
    // No sound on this device; the timer still shows.
  }
}

export async function beep(): Promise<void> {
  try {
    const asked = Date.now()
    const audio = await resumeAudio()
    // Blocked audio can resume at some later tap, when the beep would only confuse.
    if (Date.now() - asked > TOO_LATE_MS) return

    const tone = audio.createOscillator()
    const volume = audio.createGain()
    const end = audio.currentTime + 0.5
    tone.frequency.value = 880
    volume.gain.setValueAtTime(0.4, audio.currentTime)
    // Fades out, because a sudden stop clicks.
    volume.gain.exponentialRampToValueAtTime(0.001, end)
    tone.connect(volume).connect(audio.destination)
    tone.start()
    tone.stop(end)
  } catch {
    // No sound on this device; the timer still shows.
  }
}
