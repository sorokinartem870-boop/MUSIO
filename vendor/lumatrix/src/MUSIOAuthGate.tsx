import { useEffect, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { LoaderCircle } from './icons'
import { supabase, isSupabaseConfigured } from './lib/supabase'
import RealtimeApp from './RealtimeApp'
import './auth.css'

/**
 * MUSIO entry gate.
 * This intentionally has no signup/login form: users authenticate on the
 * existing MUSIO landing site. Both apps must use the same Supabase project
 * and default auth storage key so the existing session can be reused.
 */
export default function MUSIOAuthGate() {
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (!isSupabaseConfigured) {
      setLoading(false)
      return
    }

    let alive = true
    let authEventReceived = false

    // Subscribe before restoring the session so a sign-in/sign-out event that
    // occurs during getSession() cannot be overwritten by a stale snapshot.
    const { data } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      authEventReceived = true
      if (!alive) return
      setSession(nextSession)
      setLoading(false)
    })

    supabase.auth.getSession().then(({ data: sessionData, error }) => {
      if (!alive) return
      if (error) console.error('MUSIO session restore failed:', error)
      if (!authEventReceived) setSession(sessionData.session)
      setLoading(false)
    }).catch((error: unknown) => {
      if (!alive) return
      console.error('MUSIO session restore failed:', error)
      if (!authEventReceived) setSession(null)
      setLoading(false)
    })

    return () => {
      alive = false
      data.subscription.unsubscribe()
    }
  }, [])

  if (loading) {
    return <div className="auth-loading"><span className="musio-auth-mark">m</span><LoaderCircle /></div>
  }

  if (!isSupabaseConfigured) {
    return <main className="recovery-page"><section className="recovery-card">
      <h1>MUSIO is not configured</h1>
      <p>Supabase settings are missing from this build.</p>
    </section></main>
  }

  if (!session) {
    const home = import.meta.env.VITE_MUSIO_HOME_URL || '/'
    return <main className="recovery-page"><section className="recovery-card musio-auth-card">
      <span className="musio-auth-mark">m</span>
      <p>ВАШЕ ОБЩЕНИЕ. MUSIO.</p>
      <h1>Сначала войдите в MUSIO</h1>
      <span>Используйте существующий аккаунт MUSIO. Отдельная регистрация в мессенджере не нужна.</span>
      <button className="auth-submit" onClick={() => window.location.assign(home)}>Перейти ко входу MUSIO</button>
    </section></main>
  }

  return <RealtimeApp session={session} />
}
