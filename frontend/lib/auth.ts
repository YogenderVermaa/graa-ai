import { NextAuthOptions } from 'next-auth'
import CredentialsProvider from 'next-auth/providers/credentials'
import GoogleProvider from 'next-auth/providers/google'
import { getServerBackendUrl } from './api'

interface BackendAuthResponse {
  accessToken: string
  user: {
    id: string
    email: string
    name: string
    role: 'USER' | 'ADMIN'
    language: string
    primaryLanguage: string | null
    otpVerified: boolean
  }
}

const providers: NextAuthOptions['providers'] = [
  CredentialsProvider({
    name: 'credentials',
    credentials: {
      email: { label: 'Email', type: 'email' },
      password: { label: 'Password', type: 'password' },
      otp: { label: 'OTP', type: 'text' },
    },
    async authorize(credentials) {
      if (!credentials?.email || !credentials?.password) {
        throw new Error('Email and password are required')
      }
      if (!credentials?.otp) {
        throw new Error('Please enter the 6-digit OTP sent to your email')
      }

      const res = await fetch(`${getServerBackendUrl()}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: credentials.email.toLowerCase().trim(),
          password: credentials.password,
          otp: credentials.otp.trim(),
        }),
      })

      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        throw new Error(data.error || 'Invalid email, password, or OTP')
      }

      const auth = data as BackendAuthResponse
      return {
        id: auth.user.id,
        email: auth.user.email,
        name: auth.user.name,
        role: auth.user.role,
        language: auth.user.language,
        primaryLanguage: auth.user.primaryLanguage,
        otpVerified: auth.user.otpVerified,
        accessToken: auth.accessToken,
      }
    },
  }),
]

if (process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET) {
  providers.push(
    GoogleProvider({
      clientId: process.env.GOOGLE_CLIENT_ID,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET,
    })
  )
}

export const authOptions: NextAuthOptions = {
  secret:
    process.env.NEXTAUTH_SECRET ||
    process.env.AUTH_SECRET ||
    (process.env.NODE_ENV === 'development' ? 'graa-ai-dev-fallback-secret-key-32-chars-long' : undefined),
  providers,
  session: { strategy: 'jwt' },
  pages: { signIn: '/login' },
  callbacks: {
    async jwt({ token, user, account, trigger, session }) {
      // 1. Credentials login (already authenticated & OTP-verified by NestJS)
      if (user && account?.provider !== 'google') {
        token.id = user.id
        token.email = user.email ?? token.email
        token.name = user.name ?? token.name
        token.role = user.role || 'USER'
        token.language = user.language || 'en'
        token.primaryLanguage = user.primaryLanguage ?? null
        token.otpVerified = Boolean(user.otpVerified)
        token.accessToken = user.accessToken
      }

      // 2. Google OAuth login -> exchange with NestJS using internal shared secret
      if (account?.provider === 'google' && token.email) {
        try {
          const internalSecret = process.env.INTERNAL_AUTH_SECRET || process.env.NEXTAUTH_SECRET || ''
          const res = await fetch(`${getServerBackendUrl()}/api/auth/google`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Internal-Auth-Secret': internalSecret,
            },
            body: JSON.stringify({
              email: token.email.toLowerCase().trim(),
              name: user?.name || token.name || token.email.split('@')[0],
              image: user?.image || null,
            }),
          })
          if (res.ok) {
            const auth = (await res.json()) as BackendAuthResponse
            token.id = auth.user.id
            token.role = auth.user.role
            token.language = auth.user.language || 'en'
            token.primaryLanguage = auth.user.primaryLanguage ?? null
            token.otpVerified = Boolean(auth.user.otpVerified)
            token.accessToken = auth.accessToken
          }
        } catch (err) {
          console.error('Google exchange with NestJS backend failed:', err)
        }
      }

      // 3. Upgrade session after OTP verification on /verify-otp
      if (trigger === 'update' && session && typeof session === 'object') {
        const s = session as { accessToken?: string; otpVerified?: boolean }
        if (typeof s.accessToken === 'string' && s.accessToken) {
          token.accessToken = s.accessToken
        }
        if (typeof s.otpVerified === 'boolean') {
          token.otpVerified = s.otpVerified
        }
      }

      return token
    },
    async session({ session, token }) {
      session.accessToken = token.accessToken
      if (session.user) {
        session.user.id = (token.id as string) || ''
        session.user.language = (token.language as string) || 'en'
        session.user.primaryLanguage = (token.primaryLanguage as string | null) ?? null
        session.user.role = (token.role as 'USER' | 'ADMIN') || 'USER'
        session.user.otpVerified = Boolean(token.otpVerified)
      }
      return session
    },
  },
}
