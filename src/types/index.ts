export type UserRole = 'SUPERADMIN' | 'PROMOTER' | 'FINANCE' | 'GATE_OPERATOR';

export interface AuthUser {
  id: string;
  full_name: string;
  email: string;
  role: UserRole;
  assigned_gate?: string | null;
}

export type ZoneType = 'SEATED' | 'TABLE' | 'GENERAL_ADMISSION';
export type SeatStatus = 'AVAILABLE' | 'RESERVED' | 'SOLD' | 'BLOCKED';
export type EventStatus = 'DRAFT' | 'PUBLISHED' | 'SOLD_OUT' | 'PAST' | 'CANCELLED';

export interface EventZoneConfig {
  id: string;
  tempId?: string;
  name: string;
  color: string;
  zone_type: ZoneType;
  sell_whole_table: boolean;
  base_price: number;
  service_fee_percent: number;
  service_fee_fixed: number;
  tax_percent: number;
  final_public_price: number;
  total_capacity: number;
  sold_count?: number;
  reserved_count?: number;
  available_capacity?: number;
}

export interface MapSeatNode {
  id: string;
  zone_id: string;
  seat_type: 'SEAT' | 'TABLE' | 'TABLE_SEAT';
  table_group?: string | null;
  row_label?: string | null;
  seat_label: string;
  pos_x: number;
  pos_y: number;
  status: SeatStatus;
  locked_by_session?: string | null;
  locked_until?: string | null;
}

export interface MapShapeDecoration {
  id: string;
  type: 'STAGE' | 'GENERAL_ZONE' | 'RECT' | 'CIRCLE' | 'TEXT';
  label: string;
  zone_id?: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation?: number;
  color: string;
}

export interface VenueMapData {
  canvasWidth: number;
  canvasHeight: number;
  backgroundImage?: string | null;
  backgroundOpacity: number;
  shapes: MapShapeDecoration[];
  seats: MapSeatNode[];
}

export interface VenueTemplateSummary {
  id: string;
  name: string;
  city: string;
  country: string;
  total_capacity: number;
  canvas_width: number;
  canvas_height: number;
  updated_at: string;
}

export interface EventRecord {
  id: string;
  slug: string;
  title: string;
  subtitle?: string;
  description?: string;
  category: string;
  venue_name: string;
  city: string;
  country: string;
  currency: 'EUR' | 'COP';
  enabled_gateways_json: string;
  event_date: string;
  doors_open?: string | null;
  banner_url?: string | null;
  status: EventStatus;
  reservation_timeout_minutes: number;
  source_template_id?: string | null;
  map_canvas_json?: string | null;
  min_price?: number;
  total_capacity?: number;
  tickets_sold?: number;
  gross_revenue?: number;
}

export interface StaffAccreditation {
  id: string;
  event_id: string;
  badge_code: string;
  qr_payload: string;
  full_name: string;
  doc_id: string;
  company: string;
  staff_role: string;
  photo_url?: string | null;
  credential_format: 'WRISTBAND' | 'LANYARD';
  allowed_zones_json: string;
  reentry_allowed: number;
  current_inside: number;
  is_revoked: number;
  created_at: string;
}
