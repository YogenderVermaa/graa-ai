'use client'
import { useEffect } from 'react'
import { useSession } from 'next-auth/react'
import { setClientAccessToken } from '@/lib/api'

/**
 * Synchronizes the NestJS JWT access token from NextAuth session into the
 * lightweight browser API client before child effects execute.
 */
export function AuthTokenSync({ children }: { children: React.ReactNode }) {
  const { data: session } = useSession()
  // Set synchronously during render so sibling/child effects see the latest token immediately
  setClientAccessToken(session?.accessToken ?? null)

  useEffect(() => {
    setClientAccessToken(session?.accessToken ?? null)
  }, [session?.accessToken])

  return <>{children}</>
}
