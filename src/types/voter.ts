export type Gender = 'male' | 'female' | 'other';

export interface Voter {
  id: string;
  sl: string;
  name: string;
  no: string;
  father: string;
  mother: string;
  job: string;
  dob: string;
  addr: string;
  gender: Gender;
  center?: string;
  area?: string;
  ward?: string;
  division?: string;
  district?: string;
  upazila?: string;
  union?: string;
}

export type SlipElementKey =
  | 'hdr'
  | 'elec'
  | 'photo'
  | 'pos'
  | 'name'
  | 'symbol'
  | 'slogan'
  | 'info'
  | 'foot'
  | 'qr';

export type ElementBox = [number, number, number, number]; // [x%, y%, w%, h%]

export type LayoutMap = Partial<Record<SlipElementKey, ElementBox>>;

export type PhotoShape = 'rect' | 'circle' | 'rounded';
export type NameStyle = 'bar' | 'pill' | 'plain' | 'gradient';
export type InfoStyle = 'lines' | 'rows' | 'compact' | 'press-box' | 'rounded-press' | 'table-press';
export type FrameStyle =
  | 'standard'
  | 'double'
  | 'curved-right'
  | 'curved-left'
  | 'bottom-strip'
  | 'ornate-corners'
  | 'diagonal-accent'
  | 'side-spine';
export type Orientation = 'portrait' | 'landscape';
export type ElectionType = 'chairman' | 'member' | 'reserved_member' | 'mayor' | 'councilor' | 'mp';

export type PhotoSideOption = 'left' | 'right' | 'top' | 'none';
export type SymbolPosOption = 'left' | 'right' | 'bottom-left' | 'bottom-right' | 'none';
export type TextAlignOption = 'left' | 'center' | 'right';
export type VerticalPosOption = 'top' | 'middle' | 'bottom' | 'none';

export interface LayoutPlacementPrefs {
  photoSide: PhotoSideOption;
  symbolPos: SymbolPosOption;
  textAlign: TextAlignOption;
  hdrPos: TextAlignOption | 'none';
  sloganPos: VerticalPosOption;
  footPos: 'bottom' | 'none';
}

export interface ElementStyleOverride {
  align?: 'left' | 'center' | 'right';
  bold?: boolean;
  textColor?: string;
  bgColor?: string;
  border?: boolean;
  photoPosY?: number; // 0 to 100 vertical focal point
}

export interface SlipTexts {
  hdr: string;
  elec: string;
  pos: string;
  name: string;
  slogan: string;
  foot: string;
}

export interface SlipImages {
  photo?: string;
  symbol?: string;
  name?: string;
}

export interface PrintSettings {
  ori: Orientation;
  perPage: 2 | 4 | 6 | 8 | 10 | 12;
  cutMarks: boolean;
  marginMm: number;
  gapMm: number;
  slipBorder: boolean;
  batchSize: number;
}

export interface CampaignState {
  id: string;
  profileName: string;
  electionType: ElectionType;
  tpl: number;
  ar: number;
  ac: string;
  bwMode?: boolean;
  frameStyle?: FrameStyle;
  ns: NameStyle;
  sh: PhotoShape;
  is: InfoStyle;
  txt: SlipTexts;
  img: SlipImages;
  center: string;
  area: string;
  ward: string;
  blank: boolean;
  qrEnabled: boolean;
  qrValue: string;
  qrMode: 'custom' | 'voter';
  symbolName: string;
  placement?: LayoutPlacementPrefs;
  layout: LayoutMap;
  fz: Record<SlipElementKey, number>;
  elStyles: Partial<Record<SlipElementKey, ElementStyleOverride>>;
  print: PrintSettings;
  updatedAt: number;
}

export interface TemplateConfig {
  id: number;
  name: string;
  nameEn: string;
  category: 'chairman' | 'member' | 'reserved_member' | 'mayor' | 'mp' | 'universal';
  badge?: string;
  ar: number;
  ac: string;
  bwMode: boolean;
  frameStyle: FrameStyle;
  ns: NameStyle;
  sh: PhotoShape;
  is: InfoStyle;
  nf: number;
  fi: number;
  fz?: Partial<Record<SlipElementKey, number>>;
  placement: LayoutPlacementPrefs;
  L: LayoutMap;
}

export type AppView = 'agent' | 'studio' | 'voters' | 'areas' | 'campaigns' | 'print' | 'admin';
export type Language = 'bn' | 'en';

export type UserRole = 'user' | 'admin';

export interface AuthUser {
  id: number | 'admin';
  username: string;
  displayName: string;
  phone?: string;
  role: UserRole;
}

export interface PublishedDataset {
  id: string;
  title: string;
  division: string;
  district: string;
  upazila: string;
  unionName: string;
  ward: string;
  center: string;
  gender: Gender | 'mixed';
  voterCount: number;
  uploadedBy: string;
  createdAt: number;
}

export interface DistrictSummary {
  district: string;
  division: string;
  datasetCount: number;
  voterCount: number;
  upazilas: string[];
}

