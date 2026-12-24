import { DefaultSession } from 'next-auth'

declare module 'next-auth' {
  interface Session {
    accessToken?: string
    user: {
      id: string
      language?: string
      primaryLanguage?: string | null
      role?: 'USER' | 'ADMIN'
      otpVerified?: boolean
    } & DefaultSession['user']
  }

  interface User {
    id: string
    email?: string | null
    name?: string | null
    language?: string
    primaryLanguage?: string | null
    role?: 'USER' | 'ADMIN'
    otpVerified?: boolean
    accessToken?: string
  }
}

declare module 'next-auth/jwt' {
  interface JWT {
    id?: string
    language?: string
    primaryLanguage?: string | null
    role?: 'USER' | 'ADMIN'
    otpVerified?: boolean
    accessToken?: string
  }
}
