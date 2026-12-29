/**
 * Route Field's deliberately small v2 contact projection. Do not import the
 * full GAP-003 contact mapper here: that projection also carries commercial
 * potential, scoring, review state and personal contact data which this APK
 * must neither display nor use to make a route decision.
 */

export interface RouteContactWorkplace {
  id: string
  /**
   * The organization this workplace is, when the server names it: the card of
   * that organization opens by this id. A server that does not say leaves the
   * workplace a line of text, as it was.
   */
  customerId?: string
  name: string
  city?: string
  address?: string
  isPrimary: boolean
  jobTitle?: string
  phone?: string
}

export interface RouteContactDetail {
  id: string
  name: string
  /** Name parts and the version stamp: only the "propose a change" form uses them. */
  firstName?: string
  lastName?: string
  updatedAt?: string
  specialty?: string
  type?: string
  category?: string
  status?: string
  /** Added by an agent and not yet checked by a manager (CRM 2026-12-29). */
  waiting?: boolean
  workplaces: RouteContactWorkplace[]
}

function optionalString(value: unknown): string | undefined {
  if (value === null || value === undefined) return undefined
  const text = String(value).trim()
  return text || undefined
}

export function toRouteContactDetail(raw: any): RouteContactDetail {
  const workplaces = Array.isArray(raw?.workplaces) ? raw.workplaces : []
  return {
    id: String(raw?.id ?? ""),
    name: optionalString(raw?.name) ?? "",
    firstName: optionalString(raw?.firstName),
    lastName: optionalString(raw?.lastName),
    updatedAt: optionalString(raw?.updatedAt),
    specialty: optionalString(raw?.specialty),
    type: optionalString(raw?.type),
    category: optionalString(raw?.category),
    status: optionalString(raw?.status),
    waiting: raw?.waiting === true,
    workplaces: workplaces.map((workplace: any): RouteContactWorkplace => ({
      id: String(workplace?.id ?? ""),
      customerId: optionalString(workplace?.customerId),
      name: optionalString(workplace?.name) ?? "",
      city: optionalString(workplace?.city),
      address: optionalString(workplace?.address),
      isPrimary: Boolean(workplace?.isPrimary),
      jobTitle: optionalString(workplace?.jobTitle),
      phone: optionalString(workplace?.phone),
    })),
  }
}
