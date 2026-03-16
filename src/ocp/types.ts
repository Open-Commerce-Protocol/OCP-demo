// OCP (Open Commerce Protocol) type definitions

/** Capabilities a merchant supports via OCP */
export type OcpCapability =
  | 'checkout'
  | 'inventory'
  | 'returns'
  | 'tracking'

/** Merchant OCP service endpoint */
export type OcpService = {
  type: OcpCapability
  url: string
}

/** OCP discovery profile returned by /.well-known/ocp */
export type OcpProfile = {
  ocp_version: string
  merchant_name: string
  services: OcpService[]
}

/** States in the OCP checkout negotiation */
export type NegotiationState =
  | 'incomplete'
  | 'ready_for_complete'
  | 'requires_escalation'
  | 'completed'
  | 'failed'
  | 'cancelled'

/** Item in a purchase intent */
export type OcpLineItem = {
  name: string
  url?: string
  sku?: string
  quantity: number
  unit_price?: number
  currency?: string
}

/** Purchase intent sent when creating a checkout session */
export type OcpPurchaseIntent = {
  items: OcpLineItem[]
  max_total?: number
  currency?: string
  shipping_address?: OcpAddress
}

/** Shipping / billing address */
export type OcpAddress = {
  first_name?: string
  last_name?: string
  street: string
  city: string
  state?: string
  zip: string
  country: string
  phone?: string
}

/** Delegated payment credential sent to complete checkout */
export type OcpDelegatedPaymentCredential = {
  type: 'delegated_card'
  card_number: string
  card_expiry: string
  card_cvv: string
  card_name: string
  max_charge: number
  currency: string
  expires_at: string
}

/** Checkout session returned by the merchant */
export type OcpCheckoutSession = {
  session_id: string
  session_url: string
  state: NegotiationState
  total?: number
  currency?: string
  /** URL for browser escalation when state = requires_escalation */
  continue_url?: string
  /** Deal reference when state = completed */
  deal_id?: string
  message?: string
  required_fields?: string[]
}

/** Completed deal record */
export type OcpDeal = {
  deal_id: string
  merchant_name: string
  total: number
  currency: string
  items: OcpLineItem[]
  completed_at: string
}

/** Update payload for PATCH session */
export type OcpSessionUpdate = {
  shipping_address?: OcpAddress
  selected_shipping_method?: string
  promo_code?: string
}

/** Product in the merchant's inventory */
export type Product = {
  id: number
  name: string
  sku: string
  description: string | null
  price: number
  currency: string
  stock_quantity: number
  image_url: string | null
  category: string | null
}

/** Query parameters for product search */
export type OcpProductQuery = {
  keyword?: string
  category?: string
  max_price?: number
}

/** Response for product list queries */
export type OcpProductListResponse = {
  products: Product[]
  total_count: number
}
