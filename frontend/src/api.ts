export type EventInfo = {
  name: string; year: number; date: string | null; timezone: string; minimum: number; maximum: number
  welcome: string; audio: boolean; maxImages: number; maxUpload: number
}
export type Me = { name: string; revealed: boolean; available: boolean; step: number }
export type Media = { id: string; kind: 'image' | 'audio'; duration: number | null }
export type Wish = { status: 'PENDING' | 'CUSTOM' | 'SURPRISE'; text: string; media: Media[]; revision: number }
export type Result = { name: string; wish: Wish }

export class ApiError extends Error {
  constructor(message: string, public status: number) { super(message) }
}
export async function api<T>(path: string, method = 'GET', body?: object): Promise<T> {
  let response: Response
  const multipart = body instanceof FormData
  try {
    response = await fetch('/api' + path, {
      method,
      credentials: 'same-origin',
      cache: 'no-store',
      headers: {
        ...(method !== 'GET' ? { 'X-Natal-Request': '1' } : {}),
        ...(body && !multipart ? { 'Content-Type': 'application/json' } : {}),
      },
      body: multipart ? body : body ? JSON.stringify(body) : undefined,
    })
  } catch { throw new ApiError('Confira sua conexão e tente novamente.', 0) }
  if (!response.ok) {
    const error = await response.json().catch(() => null)
    throw new ApiError(error?.error || 'O serviço está indisponível. Tente novamente em instantes.', response.status)
  }
  return (response.status === 204 ? undefined : await response.json()) as T
}
export const mediaUrl = (id: string) => '/api/media/' + encodeURIComponent(id)
export const message = (error: unknown) => error instanceof ApiError ? error.message : 'Algo deu errado. Tente novamente.'
