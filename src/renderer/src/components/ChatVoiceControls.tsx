import { useCallback, useEffect, useRef, useState } from 'react'
import { Headphones, Loader2, Mic, RefreshCw, Square, Volume2, X } from 'lucide-react'
import type { Message } from '../../../shared/types'
import { getApi } from '../lib/api'
import { recordVoice, type VoiceRecording } from '../lib/recordVoice'
import { useMurmurStore } from '../store/useMurmurStore'
import { prepareReplySpeech } from '../../../shared/voice'

export function ChatVoiceControls({
  conversationId,
  messages,
  onTranscript
}: {
  conversationId: string
  messages: Message[]
  onTranscript: (text: string) => void
}): React.JSX.Element {
  const settings = useMurmurStore((s) => s.settings)
  const narration = useMurmurStore((s) => s.narration)
  const updateSettings = useMurmurStore((s) => s.updateSettings)
  const [state, setState] = useState<
    'idle' | 'starting' | 'listening' | 'transcribing' | 'generating' | 'speaking'
  >('idle')
  const [notice, setNotice] = useState('')
  const [panel, setPanel] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [systemVoices, setSystemVoices] = useState<SpeechSynthesisVoice[]>([])
  const recordingRef = useRef<VoiceRecording | null>(null)
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const generation = useRef(0)
  const activeSince = useRef(0)
  const mounted = useRef(true)
  const onTranscriptRef = useRef(onTranscript)
  useEffect(() => {
    onTranscriptRef.current = onTranscript
  }, [onTranscript])
  const seen = useRef(
    new Set(messages.filter((message) => message.status === 'done').map((message) => message.id))
  )
  const timeout = useRef<ReturnType<typeof setTimeout> | null>(null)
  const latest = [...messages]
    .reverse()
    .find((message) => message.role === 'agent' && message.status === 'done' && message.text.trim())
  const busy = state !== 'idle'

  const stop = useCallback(() => {
    generation.current++
    recordingRef.current?.cancel()
    recordingRef.current = null
    audioRef.current?.pause()
    audioRef.current = null
    window.speechSynthesis?.cancel()
    if (timeout.current) clearTimeout(timeout.current)
    if (mounted.current) setState('idle')
    if (mounted.current) setNotice('')
  }, [])
  useEffect(() => {
    mounted.current = true
    activeSince.current = Date.now()
    return () => {
      mounted.current = false
      stop()
    }
  }, [stop])
  useEffect(() => {
    const synthesis = window.speechSynthesis
    if (!synthesis) return
    const refreshSystem = (): void => setSystemVoices(synthesis.getVoices())
    refreshSystem()
    synthesis.addEventListener('voiceschanged', refreshSystem)
    return () => synthesis.removeEventListener('voiceschanged', refreshSystem)
  }, [])

  const speak = useCallback(
    async (messageId: string) => {
      stop()
      const ticket = generation.current
      const current = useMurmurStore.getState()
      if ((current.settings.chatVoiceSource ?? 'system') === 'system') {
        try {
          if (!window.speechSynthesis)
            throw new Error('Computer voices are unavailable. Choose Narration Studio instead.')
          const source = (current.messagesByConv[conversationId] ?? []).find(
            (message) => message.id === messageId
          )
          if (!source) throw new Error('Reply not found.')
          const text = prepareReplySpeech(source.text)
          if (!text || text.length > 6000)
            throw new Error('Ask for a shorter spoken reply (up to 6000 characters).')
          const voices = window.speechSynthesis.getVoices()
          const language = current.settings.chatVoiceLanguage ?? 'en'
          const selected = current.settings.chatSystemVoice
            ? voices.find((voice) => voice.voiceURI === current.settings.chatSystemVoice)
            : voices.find((voice) => voice.lang.toLowerCase().startsWith(language))
          if (current.settings.chatSystemVoice && !selected)
            throw new Error('That computer voice is unavailable. Choose another voice.')
          if (!selected && language === 'hi')
            throw new Error(
              'No Hindi computer voice is installed. Choose a Hindi voice in Narration Studio.'
            )
          const utterance = new SpeechSynthesisUtterance(text)
          if (selected) utterance.voice = selected
          utterance.lang = selected?.lang ?? 'en-US'
          utterance.onstart = () => {
            if (mounted.current && ticket === generation.current) {
              setState('speaking')
              setNotice(`Speaking · ${selected?.name ?? 'Computer voice'}`)
            }
          }
          utterance.onend = () => {
            if (mounted.current && ticket === generation.current) {
              setState('idle')
              setNotice('')
            }
          }
          utterance.onerror = () => {
            if (mounted.current && ticket === generation.current) {
              setState('idle')
              setNotice(
                'The computer voice could not speak. Choose another voice or Narration Studio.'
              )
            }
          }
          setState('speaking')
          window.speechSynthesis.speak(utterance)
        } catch (error) {
          setState('idle')
          setNotice(error instanceof Error ? error.message : 'Computer speech is unavailable.')
        }
        return
      }
      setState('generating')
      setNotice('Preparing your trained voice…')
      try {
        const api = await getApi()
        const result = await api.speakReply(messageId)
        if (!mounted.current || ticket !== generation.current) return
        const audio = new Audio(result.audio)
        audioRef.current = audio
        audio.onended = () => {
          if (mounted.current && ticket === generation.current) {
            setState('idle')
            setNotice('')
          }
        }
        audio.onerror = () => {
          if (mounted.current && ticket === generation.current) {
            setState('idle')
            setNotice('Could not play this audio. Check Narration Studio.')
          }
        }
        await audio.play()
        if (ticket !== generation.current) {
          audio.pause()
          return
        }
        setState('speaking')
        setNotice(`Speaking · ${result.voiceName}`)
      } catch (error) {
        if (mounted.current && ticket === generation.current) {
          setState('idle')
          setNotice(error instanceof Error ? error.message : 'Could not generate voice.')
        }
      }
    },
    [stop, conversationId]
  )

  useEffect(() => {
    for (const message of messages) {
      if (message.status !== 'done' || seen.current.has(message.id)) continue
      seen.current.add(message.id)
      if (settings.chatReadReplies && message.role === 'agent' && message.text.trim()) {
        // Council replies remain manual to avoid multiple voices talking over each other.
        const council =
          useMurmurStore.getState().conversations.find((item) => item.id === conversationId)
            ?.strategy === 'council'
        if (!council && state === 'idle' && message.createdAt >= activeSince.current)
          void speak(message.id)
      }
    }
  }, [messages, settings.chatReadReplies, conversationId, speak, state])

  const finishRecording = async (): Promise<void> => {
    const recording = recordingRef.current
    if (!recording) return
    recordingRef.current = null
    if (timeout.current) clearTimeout(timeout.current)
    const ticket = generation.current
    setState('transcribing')
    setNotice('Transcribing locally…')
    try {
      const wav = await recording.stop()
      const result = await (await getApi()).transcribeVoice(wav)
      if (!mounted.current || ticket !== generation.current) return
      if (result.text.trim()) onTranscriptRef.current(result.text.trim())
      setNotice(
        result.text.trim()
          ? 'Review your words, then send when ready.'
          : 'I didn’t catch that. Try speaking a little closer to the microphone.'
      )
    } catch (error) {
      if (mounted.current && ticket === generation.current)
        setNotice(error instanceof Error ? error.message : 'Could not transcribe this recording.')
    } finally {
      if (mounted.current && ticket === generation.current) setState('idle')
    }
  }

  const toggleMic = async (): Promise<void> => {
    if (state === 'listening') return finishRecording()
    stop()
    const ticket = generation.current
    setState('starting')
    setNotice('Opening microphone…')
    try {
      const recording = await recordVoice()
      if (!mounted.current || ticket !== generation.current) {
        recording.cancel()
        return
      }
      recordingRef.current = recording
      setState('listening')
      setNotice('Listening · click the mic again to finish. English dictation, up to 60 seconds.')
      timeout.current = setTimeout(() => {
        void finishRecording()
      }, 60_000)
    } catch {
      if (mounted.current && ticket === generation.current) {
        setState('idle')
        setNotice('Microphone unavailable. Check your device and Windows microphone permissions.')
      }
    }
  }

  const refresh = async (): Promise<void> => {
    setRefreshing(true)
    try {
      const value = await (await getApi()).narRefreshVoices()
      useMurmurStore.setState({ narration: value })
      if (!value.voices.some((voice) => voice.engine === 'local-gpu'))
        setNotice('Start your local Voice Studio, then refresh to see your trained voices.')
    } catch {
      setNotice('Could not refresh voices. Start Voice Studio and try again.')
    } finally {
      if (mounted.current) setRefreshing(false)
    }
  }

  return (
    <div className="relative flex items-center gap-1">
      <button
        type="button"
        aria-label={state === 'listening' ? 'Finish voice recording' : 'Speak your message'}
        aria-pressed={state === 'listening'}
        title="Speak your message · local English dictation"
        disabled={busy && state !== 'listening' && state !== 'speaking'}
        onClick={() => void toggleMic()}
        className={`flex h-9 w-9 items-center justify-center rounded-xl ${state === 'listening' ? 'bg-[var(--danger-soft)] text-[var(--danger)]' : 'text-[var(--text-muted)] hover:bg-[var(--bg-hover)]'} disabled:opacity-40`}
      >
        {state === 'starting' || state === 'transcribing' ? (
          <Loader2 size={17} className="animate-spin" />
        ) : state === 'listening' ? (
          <Square size={15} className="fill-current" />
        ) : (
          <Mic size={17} />
        )}
      </button>
      <button
        type="button"
        aria-label="Voice reply settings"
        aria-expanded={panel}
        title="Talk back with a trained voice"
        onClick={() => {
          setPanel(!panel)
          if (!panel) void refresh()
        }}
        className="flex h-9 w-9 items-center justify-center rounded-xl text-[var(--text-muted)] hover:bg-[var(--bg-hover)]"
      >
        <Headphones size={17} />
      </button>
      {busy && state !== 'listening' && (
        <button
          type="button"
          aria-label="Stop voice activity"
          onClick={stop}
          className="rounded-lg p-1.5 text-[var(--danger)]"
        >
          <Square size={14} />
        </button>
      )}
      {notice && (
        <div
          role="status"
          className="absolute bottom-12 right-0 z-20 w-72 rounded-xl border border-[var(--border-default)] glass-modal p-3 text-xs leading-relaxed text-[var(--text-secondary)]"
        >
          {notice}
          <button
            type="button"
            aria-label="Dismiss voice notice"
            onClick={() => setNotice('')}
            className="ml-2 inline-block align-middle"
          >
            <X size={12} />
          </button>
        </div>
      )}
      {panel && (
        <section
          aria-label="Trained voice replies"
          className="absolute bottom-12 right-0 z-30 w-80 rounded-2xl border border-[var(--border-default)] glass-modal p-4 shadow-xl"
        >
          <div className="mb-3 flex items-center justify-between">
            <span className="text-sm font-semibold">murmur can talk back</span>
            <button type="button" aria-label="Close voice settings" onClick={() => setPanel(false)}>
              <X size={15} />
            </button>
          </div>
          <p className="mb-3 text-xs leading-relaxed text-[var(--text-muted)]">
            Choose a voice available on your computer, or one from your Narration Studio library.
          </p>
          <label className="mb-2 block text-xs">
            Voice source
            <select
              aria-label="Reply voice source"
              value={settings.chatVoiceSource ?? 'system'}
              onChange={(event) => {
                stop()
                void updateSettings({ chatVoiceSource: event.target.value as 'system' | 'studio' })
              }}
              className="mt-1 w-full rounded-lg bg-[var(--bg-input)] p-2"
            >
              <option value="system">Computer voices</option>
              <option value="studio">Narration Studio voices</option>
            </select>
          </label>
          <label className="mb-2 block text-xs">
            Reply language
            <select
              aria-label="Spoken reply language"
              value={settings.chatVoiceLanguage ?? 'en'}
              onChange={(event) =>
                void updateSettings({
                  chatVoiceLanguage: event.target.value as 'en' | 'hi',
                  chatVoiceId: undefined,
                  chatSystemVoice: undefined
                })
              }
              className="mt-1 w-full rounded-lg bg-[var(--bg-input)] p-2"
            >
              <option value="en">English</option>
              <option value="hi">Hindi / Hinglish</option>
            </select>
          </label>
          {(settings.chatVoiceSource ?? 'system') === 'system' ? (
            <label className="mb-3 block text-xs">
              Computer voice
              <select
                aria-label="Computer reply voice"
                value={settings.chatSystemVoice ?? ''}
                onChange={(event) => {
                  stop()
                  void updateSettings({ chatSystemVoice: event.target.value || undefined })
                }}
                className="mt-1 w-full rounded-lg bg-[var(--bg-input)] p-2"
              >
                <option value="">Computer default for reply language</option>
                {systemVoices.map((voice) => (
                  <option key={voice.voiceURI} value={voice.voiceURI}>
                    {voice.name} · {voice.lang}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <>
              <label className="block text-xs">
                Reply voice
                <select
                  aria-label="Trained reply voice"
                  value={
                    settings.chatVoiceId
                      ? `${settings.chatVoiceEngine ?? 'local-gpu'}:${settings.chatVoiceId}`
                      : ''
                  }
                  onChange={(event) => {
                    const [engine, ...id] = event.target.value.split(':')
                    stop()
                    void updateSettings({
                      chatVoiceId: id.join(':') || undefined,
                      chatVoiceEngine: engine === 'aiawaaz' ? 'aiawaaz' : 'local-gpu'
                    })
                  }}
                  className="mt-1 w-full rounded-lg bg-[var(--bg-input)] p-2"
                >
                  <option value="">Choose a voice from your library</option>
                  {(narration?.voices ?? []).map((voice) => (
                    <option
                      key={`${voice.engine}:${voice.id}`}
                      value={`${voice.engine}:${voice.id}`}
                    >
                      {voice.name} · {voice.engine === 'local-gpu' ? 'local trained' : 'AI Awaaz'}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                disabled={refreshing}
                onClick={() => void refresh()}
                className="my-3 inline-flex items-center gap-1 text-xs text-[var(--accent)]"
              >
                <RefreshCw size={12} className={refreshing ? 'animate-spin' : ''} />
                Refresh voices
              </button>
              <button
                type="button"
                disabled={refreshing}
                onClick={async () => {
                  try {
                    const api = await getApi()
                    const directory = await api.pickDirectory(settings.voiceStudioDir)
                    if (!directory) return
                    setRefreshing(true)
                    const value = await api.narConnectLocalStudio(directory)
                    useMurmurStore.setState({ narration: value })
                    setNotice('Your Voice Studio is connected. Choose a voice from its library.')
                  } catch (error) {
                    setNotice(
                      error instanceof Error ? error.message : 'Could not connect Voice Studio.'
                    )
                  } finally {
                    setRefreshing(false)
                  }
                }}
                className="mb-3 block text-xs text-[var(--accent)]"
              >
                Connect a local Voice Studio folder
              </button>
            </>
          )}
          <label className="flex items-center gap-2 text-xs">
            <input
              type="checkbox"
              checked={settings.chatReadReplies ?? false}
              onChange={(event) => {
                if (!event.target.checked) stop()
                void updateSettings({ chatReadReplies: event.target.checked })
              }}
            />
            Read new replies aloud
          </label>
          <button
            type="button"
            disabled={!latest || busy}
            onClick={() => {
              setPanel(false)
              if (latest) void speak(latest.id)
            }}
            className="mt-4 inline-flex items-center gap-2 rounded-xl bg-[var(--accent-strong)] px-3 py-2 text-xs text-[var(--accent-fg)] disabled:opacity-40"
          >
            <Volume2 size={14} />
            Hear latest reply
          </button>
        </section>
      )}
    </div>
  )
}
