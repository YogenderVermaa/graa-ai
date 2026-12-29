import { notFound, redirect } from 'next/navigation'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { serverApiFetch } from '@/lib/api'
import RoadmapGraph from '@/components/RoadmapGraph'
import type { Goal } from '@/types/goal'

export const dynamic = 'force-dynamic'

export default async function GoalRoadmapPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.id || !session.accessToken) redirect('/login')

  const { id } = await params
  let goal: Goal | null = null

  try {
    const res = await serverApiFetch(`/api/goals/${id}`, session.accessToken)
    if (res.ok) {
      goal = (await res.json()) as Goal
    }
  } catch (error) {
    console.error('Failed to load goal roadmap', error)
  }

  if (!goal) notFound()

  return <RoadmapGraph initialGoal={goal} />
}
