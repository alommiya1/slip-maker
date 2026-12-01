import React, { useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  CampaignState,
  ElementBox,
  SlipElementKey,
  Voter,
} from '../types/voter';

export const SAMPLE_VOTER: Voter = {
  id: 'sample',
  sl: '০০১',
  name: 'শ্রী সঞ্জিবন বাবু',
  no: '১৯২৫৯৫০০০০০০১',
  father: 'শ্রী সুভাস চন্দ্র দাস',
  mother: 'জোসনা রানী',
  job: 'ব্যবসা',
  dob: '০৬/০৫/১৯৮৯',
  addr: 'রিশি বাড়ী, বড় কান্দা, নারায়ণপুর',
  gender: 'male',
  center: '',
  area: '',
  ward: '',
};

const BN_TO_EN_DIGITS = '০১২৩৪৫৬৭৮৯';
function toAsciiDigits(str: string): string {
  return (str || '').replace(/[০-৯]/g, (d) => {
    const idx = BN_TO_EN_DIGITS.indexOf(d);
    return idx >= 0 ? String(idx) : d;
  });
}

function utf8ByteLength(str: string): number {
  let bytes = 0;
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    if (code <= 0x7f) bytes += 1;
    else if (code <= 0x7ff) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff) {
      bytes += 4;
      i++;
    } else bytes += 3;
  }
  return bytes;
}

export function buildVoterQrPayload(
  voter: Voter,
  center: string,
  area: string,
  ward: string,
  blank: boolean
): string {
  const MAX_QR_BYTES = 140;
  if (blank) {
    const blankData: Record<string, string> = { type: 'VOTER_SLIP' };
    if (ward) blankData.ward = toAsciiDigits(ward).slice(0, 12);
    if (center) {
      const c = center.trim().slice(0, 24);
      const next = JSON.stringify({ ...blankData, center: c });
      if (utf8ByteLength(next) <= MAX_QR_BYTES) blankData.center = c;
    }
    if (area) {
      const a = area.trim().slice(0, 18);
      const next = JSON.stringify({ ...blankData, area: a });
      if (utf8ByteLength(next) <= MAX_QR_BYTES) blankData.area = a;
    }
    return JSON.stringify(blankData);
  }

  const data: Record<string, string> = {};
  if (voter.sl) data.sl = toAsciiDigits(voter.sl).slice(0, 10);
  if (voter.no) data.no = toAsciiDigits(voter.no).slice(0, 20);
  if (voter.name) data.name = voter.name.trim().slice(0, 24);
  if (voter.dob) data.dob = toAsciiDigits(voter.dob).slice(0, 12);
  if (ward) data.ward = toAsciiDigits(ward).slice(0, 10);

  const optionalFields: Array<[string, string, number]> = [
    ['father', voter.father || '', 20],
    ['center', center || '', 22],
    ['area', area || '', 16],
  ];
  for (const [key, raw, maxChars] of optionalFields) {
    const trimmed = raw.trim().slice(0, maxChars);
    if (!trimmed) continue;
    const candidate = JSON.stringify({ ...data, [key]: trimmed });
    if (utf8ByteLength(candidate) <= MAX_QR_BYTES) {
      data[key] = trimmed;
    }
  }
  return JSON.stringify(data);
}

export function QrCodeSvg({ value }: { value: string }) {
  const pathData = useMemo(() => {
    if (!value) return null;
    try {
      const qr = QRCode.create(value, { errorCorrectionLevel: 'L' });
      const size = qr.modules.size;
      const data = qr.modules.data;
      let d = '';
      for (let r = 0; r < size; r++) {
        for (let c = 0; c < size; c++) {
          if (data[r * size + c]) {
            d += `M${c},${r}h1v1h-1z`;
          }
        }
      }
      return { size, d };
    } catch {
      return null;
    }
  }, [value]);

  if (!pathData) {
    return (
      <div className="w-full h-full grid place-items-center bg-slate-100 text-[8px] text-slate-500">
        QR
      </div>
    );
  }

  return (
    <svg
      viewBox={`-2 -2 ${pathData.size + 4} ${pathData.size + 4}`}
      shapeRendering="crispEdges"
      className="w-full h-full block bg-white"
      role="img"
      aria-label="Voter QR Code"
    >
      <rect x={-2} y={-2} width={pathData.size + 4} height={pathData.size + 4} fill="#ffffff" />
      <path d={pathData.d} fill="#000000" />
    </svg>
  );
}

interface SlipRendererProps {
  campaign: CampaignState;
  voter?: Voter;
  unitValue: string;
  widthStyle?: string;
  heightStyle?: string;
  editable?: boolean;
  selectedKey?: SlipElementKey | null;
  snapEnabled?: boolean;
  onSelect?: (key: SlipElementKey | null) => void;
  onUpdateBox?: (key: SlipElementKey, box: ElementBox) => void;
  onCommitLayout?: () => void;
  showSlipBorder?: boolean;
  className?: string;
}

const ELEMENT_ORDER: SlipElementKey[] = [
  'photo',
  'hdr',
  'elec',
  'pos',
  'name',
  'symbol',
  'slogan',
  'info',
  'foot',
  'qr',
];

function splitPositionText(raw: string): { lead: string; tag: string } | null {
  const clean = (raw || '').trim();
  if (!clean) return null;
  const match = clean.match(/^(.+?)\s+(পদপ্রার্থী|প্রার্থী)$/);
  if (match && match[1].trim().length >= 2) {
    return { lead: match[1].trim(), tag: match[2].trim() };
  }
  return null;
}

let cachedMeasureCtx: CanvasRenderingContext2D | null | undefined;
function getMeasureCtx(): CanvasRenderingContext2D | null {
  if (cachedMeasureCtx !== undefined) return cachedMeasureCtx;
  if (typeof document === 'undefined') {
    cachedMeasureCtx = null;
    return null;
  }
  try {
    const c = document.createElement('canvas');
    cachedMeasureCtx = c.getContext('2d');
  } catch {
    cachedMeasureCtx = null;
  }
  return cachedMeasureCtx;
}

function estimateBanglaWidthU(
  text: string,
  fontSizeU: number,
  fontWeight: number | string = 700
): number {
  if (!text) return 0;
  const ctx = getMeasureCtx();
  if (ctx) {
    ctx.font = `${fontWeight} ${fontSizeU * 10}px "Noto Sans Bengali", "Hind Siliguri", "Plus Jakarta Sans", sans-serif`;
    return (ctx.measureText(text).width / 10) * 1.04;
  }
  let units = 0;
  for (const ch of text) {
    if (ch === ' ') units += 0.3;
    else if (/[\u09BC\u09CD]/.test(ch)) units += 0.22;
    else if (/[\u09BE\u09BF\u09C0\u09C1-\u09C4\u09C7\u09C8\u09CB\u09CC\u09D7]/.test(ch)) {
      units += 0.38;
    } else if (/[.,:;·\-|()/\u0964]/.test(ch)) units += 0.34;
    else if (/[0-9০-৯]/.test(ch)) units += 0.62;
    else units += 0.72;
  }
  return units * fontSizeU * (Number(fontWeight) >= 800 ? 1.06 : 1);
}

function countWrappedLinesU(text: string, availW: number, fontSizeU: number, fontWeight: number | string): number {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0) return 1;
  let lines = 1;
  let curW = 0;
  const spaceW = estimateBanglaWidthU(' ', fontSizeU, fontWeight);
  for (const w of words) {
    const ww = estimateBanglaWidthU(w, fontSizeU, fontWeight);
    if (ww > availW * 0.94) {
      // Single word wider than line
      return 99;
    }
    if (curW === 0) {
      curW = ww;
    } else if (curW + spaceW + ww <= availW * 0.94) {
      curW += spaceW + ww;
    } else {
      lines++;
      curW = ww;
    }
  }
  return lines;
}

function fitTextToBox(
  text: string,
  box: ElementBox | undefined,
  ar: number,
  baseFz: number,
  opts: {
    lineHeight?: number;
    hPadU?: number;
    vPadU?: number;
    singleLine?: boolean;
    allowWrapFallback?: boolean;
    fontWeight?: number;
    minFz?: number;
    extraWidthU?: number;
  } = {}
): number {
  if (!box) return baseFz;
  const {
    lineHeight = 1.28,
    hPadU = 1.6,
    vPadU = 0.5,
    singleLine = false,
    allowWrapFallback = false,
    fontWeight = 700,
    minFz = 0.88,
    extraWidthU = 0,
  } = opts;
  const availW = Math.max(4, box[2] - hPadU - extraWidthU);
  const availH = Math.max(2, box[3] / Math.max(0.4, ar) - vPadU);
  const lines = (text || '').split('\n').map((l) => l.trim()).filter(Boolean);
  if (lines.length === 0) return baseFz;

  const singleFloor = allowWrapFallback ? Math.max(minFz, Number((baseFz * 0.62).toFixed(2))) : minFz;
  for (let f = baseFz; f >= singleFloor; f = Number((f - 0.08).toFixed(2))) {
    if (singleLine) {
      const maxLineW = Math.max(...lines.map((l) => estimateBanglaWidthU(l, f, fontWeight)));
      const totalH = lines.length * f * lineHeight;
      if (maxLineW <= availW * 0.94 && totalH <= availH * 0.91) {
        return f;
      }
    } else {
      let wrappedLines = 0;
      for (const l of lines) {
        wrappedLines += countWrappedLinesU(l, availW, f, fontWeight);
      }
      const totalH = wrappedLines * f * lineHeight;
      if (wrappedLines < 90 && totalH <= availH * 0.91) {
        return f;
      }
    }
  }

  if (allowWrapFallback) {
    for (let f = baseFz * 0.85; f >= minFz; f = Number((f - 0.08).toFixed(2))) {
      let wrappedLines = 0;
      for (const l of lines) {
        wrappedLines += countWrappedLinesU(l, availW, f, fontWeight);
      }
      const totalH = wrappedLines * f * lineHeight;
      if (wrappedLines <= 3 && totalH <= availH * 0.91) {
        return Number(f.toFixed(2));
      }
    }
  }

  return minFz;
}

function fitInfoBoxFontSize(
  lines: string[],
  box: ElementBox | undefined,
  ar: number,
  baseFz: number,
  opts: {
    hPadU?: number;
    extraVerticalU?: number;
    lineHeight?: number;
    minFz?: number;
  } = {}
): number {
  if (!box) return baseFz;
  const { hPadU = 2.4, extraVerticalU = 3.2, lineHeight = 1.28, minFz = 1.05 } = opts;
  const availW = Math.max(10, box[2] - hPadU);
  const availH = Math.max(8, box[3] / Math.max(0.4, ar) - extraVerticalU);

  for (let f = baseFz; f >= minFz; f = Number((f - 0.07).toFixed(2))) {
    let wrapped = 0;
    for (const l of lines) {
      const w = estimateBanglaWidthU(l, f, 500);
      wrapped += Math.max(1, Math.ceil(w / (availW * 0.94)));
    }
    if (wrapped * f * lineHeight <= availH * 0.93) {
      return f;
    }
  }
  return minFz;
}

// Local % clip-paths aligned with the SVG S-curve backdrop for Demo 3 & Template 6
const CURVE_RIGHT_PHOTO_CLIP =
  'polygon(0% 0%, 100% 0%, 100% 100%, 28% 100%, 18% 86%, 8% 72%, 9% 56%, 19% 40%, 24% 26%, 14% 12%)';
const CURVE_LEFT_PHOTO_CLIP =
  'polygon(0% 0%, 100% 0%, 86% 12%, 76% 26%, 81% 40%, 91% 56%, 92% 72%, 82% 86%, 72% 100%, 0% 100%)';

export const SlipRenderer: React.FC<SlipRendererProps> = ({
  campaign,
  voter = SAMPLE_VOTER,
  unitValue,
  widthStyle = '100%',
  heightStyle = '100%',
  editable = false,
  selectedKey = null,
  snapEnabled = true,
  onSelect,
  onUpdateBox,
  onCommitLayout,
  showSlipBorder = true,
  className = '',
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [guideX, setGuideX] = useState<number | null>(null);
  const [guideY, setGuideY] = useState<number | null>(null);

  const isBw = campaign.bwMode ?? true;
  const ac = isBw ? '#111111' : campaign.ac || '#111111';
  const inkMuted = isBw ? '#374151' : '#334155';
  const frameStyle = campaign.frameStyle || 'standard';

  const u = (factor: number) => `calc(${factor} * var(--u))`;
  const ar = campaign.ar || 1;
  const fsVal = (valU: number) => `calc(${valU} * var(--u))`;

  // Priority: Voter list's center/area/ward -> Candidate option -> cleanly blank
  const effectiveCenter = (voter.center || campaign.center || '').trim();
  const effectiveArea = (voter.area || campaign.area || '').trim();
  const effectiveWard = (voter.ward || campaign.ward || '').trim();
  const showQr = campaign.qrEnabled !== false;
  const qrPayload =
    campaign.qrMode === 'custom' && campaign.qrValue.trim()
      ? campaign.qrValue.trim()
      : buildVoterQrPayload(voter, effectiveCenter, effectiveArea, effectiveWard, campaign.blank);

  const val = (s: string) => (campaign.blank ? '' : s);

  const renderLines = (text: string) => {
    const lines = (text || '').split('\n');
    return lines.map((line, i) => (
      <React.Fragment key={i}>
        {line}
        {i < lines.length - 1 && <br />}
      </React.Fragment>
    ));
  };

  const handlePointerDown = (e: React.PointerEvent, key: SlipElementKey) => {
    if (!editable || !containerRef.current || !onUpdateBox) {
      if (onSelect) {
        e.stopPropagation();
        onSelect(key);
      }
      return;
    }
    e.stopPropagation();
    e.preventDefault();
    onSelect?.(key);

    const target = e.target as HTMLElement;
    const isResize = target.dataset.resize === 'true';
    const rect = containerRef.current.getBoundingClientRect();
    const startBox = [...(campaign.layout[key] || [0, 0, 20, 20])] as ElementBox;
    const startX = e.clientX;
    const startY = e.clientY;

    const snap = (v: number) => (snapEnabled ? Math.round(v * 2) / 2 : v);

    const onMove = (ev: PointerEvent) => {
      const dxPct = ((ev.clientX - startX) / rect.width) * 100;
      const dyPct = ((ev.clientY - startY) / rect.height) * 100;

      let [x, y, w, h] = startBox;
      if (isResize) {
        w = snap(Math.min(100 - x, Math.max(5, startBox[2] + dxPct)));
        h = snap(Math.min(100 - y, Math.max(3.5, startBox[3] + dyPct)));
      } else {
        x = snap(Math.min(100 - w, Math.max(0, startBox[0] + dxPct)));
        y = snap(Math.min(100 - h, Math.max(0, startBox[1] + dyPct)));

        const cx = x + w / 2;
        const cy = y + h / 2;
        if (Math.abs(cx - 50) < 1.2) {
          x = 50 - w / 2;
          setGuideX(50);
        } else {
          setGuideX(null);
        }
        if (Math.abs(cy - 50) < 1.2) {
          y = 50 - h / 2;
          setGuideY(50);
        } else {
          setGuideY(null);
        }
      }

      onUpdateBox(key, [
        Number(x.toFixed(2)),
        Number(y.toFixed(2)),
        Number(w.toFixed(2)),
        Number(h.toFixed(2)),
      ]);
    };

    const onUp = () => {
      setGuideX(null);
      setGuideY(null);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      onCommitLayout?.();
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const renderElementContent = (key: SlipElementKey) => {
    const ov = campaign.elStyles[key] || {};
    const box = campaign.layout[key];
    const placementAlign = campaign.placement?.textAlign || 'center';
    const defaultAlign: 'left' | 'center' | 'right' =
      key === 'hdr'
        ? campaign.placement?.hdrPos && campaign.placement.hdrPos !== 'none'
          ? campaign.placement.hdrPos
          : 'center'
        : key === 'pos'
        ? box && box[2] <= 26
          ? 'center'
          : placementAlign
        : key === 'slogan'
        ? box && box[2] <= 30
          ? 'center'
          : placementAlign
        : key === 'foot'
        ? box && box[0] >= 55
          ? 'center'
          : frameStyle === 'bottom-strip'
          ? 'center'
          : placementAlign
        : key === 'name'
        ? box && box[2] >= 85
          ? 'center'
          : placementAlign
        : placementAlign;
    const align = ov.align || defaultAlign;
    const textAlignClass =
      align === 'left'
        ? 'text-left justify-start'
        : align === 'right'
        ? 'text-right justify-end'
        : 'text-center justify-center';

    switch (key) {
      case 'hdr': {
        const bordered =
          ov.border !== undefined
            ? ov.border
            : campaign.is === 'press-box' || frameStyle === 'double' || frameStyle === 'ornate-corners';
        const fittedHdr = fitTextToBox(campaign.txt.hdr, box, ar, campaign.fz.hdr ?? 2.6, {
          singleLine: !campaign.txt.hdr.includes('\n'),
          lineHeight: 1.32,
          hPadU: bordered ? 4.4 : 1.2,
          vPadU: bordered ? 0.85 : 0.4,
          fontWeight: 700,
          minFz: 0.82,
        });
        return (
          <div className={`w-full h-full flex items-center ${textAlignClass}`}>
            <div
              style={{
                fontSize: fsVal(fittedHdr),
                color: isBw ? '#111111' : ov.textColor || '#111827',
                backgroundColor: ov.bgColor || 'transparent',
                borderColor: bordered ? ac : 'transparent',
                borderWidth: bordered ? '1.2px' : 0,
                borderStyle: 'solid',
                borderRadius: '999px',
                padding: bordered ? `${u(0.2)} ${u(1.8)}` : `0 ${u(0.35)}`,
                lineHeight: 1.32,
              }}
              className="inline-flex items-center justify-center font-bold max-w-full whitespace-nowrap"
            >
              <span>{renderLines(campaign.txt.hdr)}</span>
            </div>
          </div>
        );
      }

      case 'elec': {
        const fittedElec = fitTextToBox(
          campaign.txt.elec,
          box,
          ar,
          campaign.fz.elec ?? 2.8,
          {
            singleLine: false,
            lineHeight: 1.28,
            hPadU: 1.0,
            vPadU: 0.45,
            fontWeight: 700,
            minFz: 0.85,
          }
        );
        return (
          <div
            style={{
              fontSize: fsVal(fittedElec),
              color: isBw ? '#111111' : ov.textColor || '#111827',
              backgroundColor: ov.bgColor || 'transparent',
              lineHeight: 1.28,
              padding: `0 ${u(0.35)}`,
              wordBreak: 'keep-all',
              overflowWrap: 'break-word',
            }}
            className={`w-full h-full flex items-center font-bold ${textAlignClass}`}
          >
            <div className="w-full">{renderLines(campaign.txt.elec)}</div>
          </div>
        );
      }

      case 'pos': {
        const split = splitPositionText(campaign.txt.pos);
        const fittedPos = fitTextToBox(
          campaign.txt.pos,
          box,
          ar,
          campaign.fz.pos ?? 3.0,
          {
            singleLine: true,
            lineHeight: 1.24,
            hPadU: split ? 6.2 : 4.0,
            vPadU: 0.75,
            fontWeight: 800,
            minFz: 0.82,
          }
        );
        if (split) {
          return (
            <div
              style={{ padding: `0 ${u(0.55)}` }}
              className={`w-full h-full flex items-center gap-[2.5%] ${textAlignClass}`}
            >
              <div
                style={{
                  fontSize: fsVal(fittedPos),
                  backgroundColor: isBw ? '#111111' : ov.bgColor || ac,
                  color: '#ffffff',
                  padding: `${u(0.24)} ${u(1.2)}`,
                  transform: 'skewX(-10deg)',
                  lineHeight: 1.24,
                }}
                className="inline-flex items-center font-extrabold shrink-0 whitespace-nowrap"
              >
                <span style={{ transform: 'skewX(10deg)' }}>{split.lead}</span>
              </div>
              <div
                style={{
                  fontSize: fsVal(Number((fittedPos * 0.86).toFixed(2))),
                  backgroundColor: isBw ? '#e5e7eb' : '#f1f5f9',
                  color: isBw ? '#111111' : '#0f172a',
                  borderBottom: `1.5px solid ${ac}`,
                  padding: `${u(0.18)} ${u(0.85)}`,
                  transform: 'skewX(-10deg)',
                  lineHeight: 1.24,
                }}
                className="inline-flex items-center font-bold shrink-0 whitespace-nowrap"
              >
                <span style={{ transform: 'skewX(10deg)' }}>{split.tag}</span>
              </div>
            </div>
          );
        }
        return (
          <div
            style={{ padding: `0 ${u(0.55)}` }}
            className={`w-full h-full flex items-center ${textAlignClass}`}
          >
            <div
              style={{
                fontSize: fsVal(fittedPos),
                color: '#ffffff',
                backgroundColor: isBw ? '#111111' : ov.bgColor || ac,
                padding: `${u(0.24)} ${u(1.3)}`,
                transform: 'skewX(-10deg)',
                lineHeight: 1.24,
              }}
              className="inline-flex items-center font-extrabold whitespace-nowrap"
            >
              <span style={{ transform: 'skewX(10deg)' }}>{renderLines(campaign.txt.pos)}</span>
            </div>
          </div>
        );
      }

      case 'name': {
        if (campaign.img.name) {
          return (
            <img
              src={campaign.img.name}
              alt="Candidate Name"
              style={isBw ? { filter: 'grayscale(100%) contrast(1.25)' } : undefined}
              className="w-full h-full object-contain block"
            />
          );
        }
        const isBar = campaign.ns === 'bar';
        const isPill = campaign.ns === 'pill';
        const isGrad = campaign.ns === 'gradient';
        const hasFill = isBar || isPill || isGrad;
        const fittedName = fitTextToBox(
          campaign.txt.name,
          box,
          ar,
          campaign.fz.name ?? 5.0,
          {
            singleLine: !campaign.txt.name.includes('\n'),
            allowWrapFallback: true,
            lineHeight: 1.26,
            hPadU: isPill ? 5.2 : hasFill ? 3.2 : 1.0,
            vPadU: 0.75,
            fontWeight: 800,
            minFz: 1.05,
          }
        );
        return (
          <div
            style={{
              fontSize: fsVal(fittedName),
              color: isBw
                ? hasFill
                  ? '#ffffff'
                  : '#111111'
                : ov.textColor || (hasFill ? '#ffffff' : ac),
              background:
                ov.bgColor ||
                (isGrad
                  ? isBw
                    ? 'linear-gradient(90deg, #111111, #374151)'
                    : `linear-gradient(90deg, ${ac}, #0f172a)`
                  : isBar || isPill
                  ? ac
                  : 'transparent'),
              borderRadius: isPill ? '999px' : isBar ? u(0.5) : '0px',
              lineHeight: 1.26,
              padding: `${u(0.15)} ${isPill ? u(2.2) : hasFill ? u(1.4) : u(0.35)}`,
              wordBreak: 'keep-all',
              overflowWrap: 'break-word',
            }}
            className={`w-full h-full flex items-center font-extrabold tracking-tight ${textAlignClass}`}
          >
            <div className="w-full">{renderLines(campaign.txt.name)}</div>
          </div>
        );
      }

      case 'slogan': {
        const showBox = ov.border === true || Boolean(ov.bgColor);
        const fittedSlogan = fitTextToBox(
          campaign.txt.slogan,
          box,
          ar,
          campaign.fz.slogan ?? 2.8,
          {
            singleLine: false,
            lineHeight: 1.28,
            hPadU: 1.2,
            vPadU: 0.45,
            fontWeight: 800,
            minFz: 0.9,
          }
        );
        return (
          <div
            style={{
              fontSize: fsVal(fittedSlogan),
              color: isBw ? '#111111' : ov.textColor || '#111827',
              backgroundColor: ov.bgColor || 'transparent',
              border: showBox ? `1.2px solid ${ac}` : 'none',
              borderRadius: showBox ? u(1.2) : '0px',
              lineHeight: 1.28,
              padding: `0 ${u(0.45)}`,
              wordBreak: 'keep-all',
              overflowWrap: 'break-word',
            }}
            className={`w-full h-full flex items-center font-extrabold ${textAlignClass}`}
          >
            <div className="w-full">{renderLines(campaign.txt.slogan)}</div>
          </div>
        );
      }

      case 'foot': {
        const isDarkStrip = frameStyle === 'bottom-strip';
        const fittedFoot = fitTextToBox(
          campaign.txt.foot,
          box,
          ar,
          campaign.fz.foot ?? 2.0,
          {
            singleLine: false,
            lineHeight: 1.26,
            hPadU: isDarkStrip ? 2.8 : 1.0,
            vPadU: 0.4,
            fontWeight: isDarkStrip ? 700 : 600,
            minFz: 0.85,
          }
        );
        return (
          <div
            style={{
              fontSize: fsVal(fittedFoot),
              color: isDarkStrip ? '#ffffff' : isBw ? '#111111' : ov.textColor || inkMuted,
              backgroundColor: isDarkStrip ? ac : ov.bgColor || 'transparent',
              padding: isDarkStrip ? `0 ${u(1.4)}` : `0 ${u(0.4)}`,
              lineHeight: 1.26,
              wordBreak: 'keep-all',
              overflowWrap: 'break-word',
            }}
            className={`w-full h-full flex items-center ${
              isDarkStrip ? 'font-bold' : 'font-semibold'
            } ${textAlignClass}`}
          >
            <div className="w-full">{renderLines(campaign.txt.foot)}</div>
          </div>
        );
      }

      case 'photo': {
        const isCurvedRightPhoto =
          frameStyle === 'curved-right' && Boolean(box && box[0] >= 60 && box[3] >= 90);
        const isCurvedLeftPhoto =
          frameStyle === 'curved-left' && Boolean(box && box[0] <= 5 && box[3] >= 90);
        const isCurved = isCurvedRightPhoto || isCurvedLeftPhoto;

        const focalY = campaign.elStyles.photo?.photoPosY ?? 18;
        const borderRadius = isCurved
          ? '0px'
          : campaign.sh === 'circle'
          ? '50%'
          : campaign.sh === 'rounded'
          ? u(2)
          : '0px';

        return (
          <div
            style={{
              borderRadius,
              clipPath: isCurvedRightPhoto
                ? CURVE_RIGHT_PHOTO_CLIP
                : isCurvedLeftPhoto
                ? CURVE_LEFT_PHOTO_CLIP
                : undefined,
              border: isCurved
                ? 'none'
                : campaign.sh === 'circle'
                ? `${u(0.45)} solid ${ac}`
                : campaign.sh === 'rounded'
                ? `1px solid ${ac}`
                : 'none',
            }}
            className={`w-full h-full overflow-hidden ${isCurved ? 'bg-transparent' : 'bg-slate-100'}`}
          >
            {campaign.img.photo ? (
              <img
                src={campaign.img.photo}
                alt="Candidate"
                style={{
                  objectPosition: `50% ${focalY}%`,
                  filter: isBw ? 'grayscale(100%) contrast(1.12)' : undefined,
                }}
                className="w-full h-full object-cover block"
              />
            ) : editable ? (
              <div className="w-full h-full grid place-items-center text-slate-500 text-[11px] font-medium text-center p-1 border border-dashed border-slate-300">
                প্রার্থীর ছবি
              </div>
            ) : null}
          </div>
        );
      }

      case 'symbol':
        return (
          <div className="w-full h-full flex flex-col items-center justify-center overflow-hidden">
            {campaign.img.symbol ? (
              <img
                src={campaign.img.symbol}
                alt={campaign.symbolName || 'Symbol'}
                style={isBw ? { filter: 'grayscale(100%) contrast(1.22)' } : undefined}
                className="w-full h-full object-contain block"
              />
            ) : editable ? (
              <div className="w-full h-full grid place-items-center bg-slate-100 text-slate-400 text-[11px] font-medium text-center p-1 border border-dashed border-slate-300">
                মার্কা / প্রতীক
              </div>
            ) : null}
          </div>
        );

      case 'qr': {
        if (!showQr && !editable) return null;
        return (
          <div
            style={{ borderColor: ac, padding: u(0.25) }}
            className="w-full h-full bg-white border flex items-center justify-center"
          >
            <QrCodeSvg value={qrPayload} />
          </div>
        );
      }

      case 'info': {
        const infoBox = campaign.layout.info;
        const hasInlineQr = showQr && !campaign.layout.qr;
        const infoW = infoBox ? infoBox[2] : 60;
        const infoH_u = infoBox ? infoBox[3] / Math.max(0.4, ar) : 30;
        const qrSizeU = Number(
          Math.max(7.0, Math.min(12.2, infoH_u * 0.45, infoW * 0.21)).toFixed(2)
        );
        const qrAddonW = hasInlineQr ? qrSizeU + 1.4 : 0;

        const inlineQrBadge = hasInlineQr ? (
          <div
            style={{
              width: u(qrSizeU),
              height: u(qrSizeU),
              borderColor: ac,
              padding: u(0.28),
            }}
            className="shrink-0 bg-white border flex items-center justify-center self-center"
          >
            <QrCodeSvg value={qrPayload} />
          </div>
        ) : null;

        const jobDob = [
          val(voter.job) ? `পেশা: ${val(voter.job)}` : '',
          val(voter.dob) ? `জন্ম তারিখ: ${val(voter.dob)}` : '',
        ]
          .filter(Boolean)
          .join(', ');

        const slNameLine = `${val(voter.sl)}${voter.sl && !campaign.blank ? '. ' : ''}নাম: ${val(voter.name)}`;
        const voterNoLine = `ভোটার নং: ${val(voter.no)}`;
        const fatherLine = `পিতা: ${val(voter.father)}`;
        const motherLine = `মাতা: ${val(voter.mother)}`;
        const jobLine = jobDob || 'পেশা: ';
        const addrLine = `ঠিকানা: ${val(voter.addr)}`;
        const centerLine = `কেন্দ্রের নামঃ ${effectiveCenter}`;
        const areaWardLine = `ভোটার এলাকাঃ ${effectiveArea}  ওয়ার্ডঃ ${effectiveWard}`;

        const allStandardLines = [
          centerLine,
          areaWardLine,
          slNameLine,
          voterNoLine,
          fatherLine,
          motherLine,
          jobLine,
          addrLine,
        ];

        // Demo 1 style: Centered "ভোটারের তথ্য" pill sitting on top edge of bordered box
        if (campaign.is === 'press-box') {
          const fittedInfo = fitInfoBoxFontSize(allStandardLines, infoBox, ar, campaign.fz.info ?? 2.6, {
            hPadU: 2.8 + qrAddonW,
            extraVerticalU: 5.2,
            lineHeight: 1.28,
            minFz: 1.05,
          });
          return (
            <div
              style={{ fontSize: fsVal(fittedInfo), paddingTop: u(1.5) }}
              className="w-full h-full relative text-black flex flex-col"
            >
              <div
                style={{
                  border: `1.3px solid ${ac}`,
                  borderRadius: '999px',
                  padding: `${u(0.14)} ${u(1.8)}`,
                  fontSize: fsVal(Number((fittedInfo * 0.88).toFixed(2))),
                  lineHeight: 1.24,
                }}
                className="absolute top-0 left-1/2 -translate-x-1/2 bg-white font-extrabold z-10 whitespace-nowrap"
              >
                ভোটারের তথ্য
              </div>
              <div
                style={{
                  border: `1.5px solid ${ac}`,
                  lineHeight: 1.28,
                }}
                className="w-full flex-1 min-h-0 bg-white overflow-hidden flex flex-col"
              >
                <div
                  style={{
                    borderBottom: `1.2px solid ${ac}`,
                    padding: `${u(2.15)} ${u(1.1)} ${u(0.45)}`,
                  }}
                  className="font-bold shrink-0"
                >
                  <div className="break-words">{centerLine}</div>
                  <div className="flex items-start justify-between gap-2">
                    <span className="break-words min-w-0">ভোটার এলাকাঃ {effectiveArea}</span>
                    <span className="shrink-0">ওয়ার্ডঃ {effectiveWard}</span>
                  </div>
                </div>
                <div
                  style={{ padding: `${u(0.45)} ${u(1.0)}`, gap: u(0.8) }}
                  className="flex-1 min-h-0 overflow-hidden flex items-stretch font-medium"
                >
                  <div className="flex-1 min-w-0 flex flex-col justify-evenly">
                    <div className="break-words font-bold tabular-nums">{slNameLine}</div>
                    <div className="break-words">
                      ভোটার নং: <span className="font-bold tabular-nums">{val(voter.no)}</span>
                    </div>
                    <div className="break-words">{fatherLine}</div>
                    <div className="break-words">{motherLine}</div>
                    <div className="break-words tabular-nums">{jobLine}</div>
                    <div className="break-words">{addrLine}</div>
                  </div>
                  {inlineQrBadge}
                </div>
              </div>
            </div>
          );
        }

        // Demo 2 style: Rounded press card with inner center header & bold clean lines
        if (campaign.is === 'rounded-press') {
          const fittedInfo = fitInfoBoxFontSize(allStandardLines, infoBox, ar, campaign.fz.info ?? 2.2, {
            hPadU: 2.8 + qrAddonW,
            extraVerticalU: 2.9,
            lineHeight: 1.28,
            minFz: 1.02,
          });
          return (
            <div
              style={{
                fontSize: fsVal(fittedInfo),
                border: `1.5px solid ${ac}`,
                borderRadius: u(2),
                padding: `${u(0.55)} ${u(1.0)}`,
                lineHeight: 1.28,
              }}
              className="w-full h-full bg-white text-black overflow-hidden flex flex-col"
            >
              <div
                style={{
                  border: `1.2px solid ${ac}`,
                  padding: `${u(0.35)} ${u(0.8)}`,
                  marginBottom: u(0.3),
                }}
                className="shrink-0"
              >
                <div className="font-extrabold break-words">ভোট কেন্দ্রঃ {effectiveCenter}</div>
                <div className="flex items-start justify-between gap-2 font-bold">
                  <span className="break-words min-w-0">ভোটার এলাকাঃ {effectiveArea}</span>
                  <span className="shrink-0">ওয়ার্ডঃ {effectiveWard}</span>
                </div>
              </div>
              <div
                style={{ gap: u(0.8) }}
                className="flex-1 min-h-0 overflow-hidden flex items-stretch font-medium px-0.5"
              >
                <div className="flex-1 min-w-0 flex flex-col justify-evenly">
                  <div className="break-words font-bold tabular-nums">{slNameLine}</div>
                  <div className="break-words">
                    ভোটার নং: <span className="font-bold tabular-nums">{val(voter.no)}</span>
                  </div>
                  <div className="break-words">{fatherLine}</div>
                  <div className="break-words">{motherLine}</div>
                  <div className="break-words tabular-nums">{jobLine}</div>
                  <div className="break-words">{addrLine}</div>
                </div>
                {inlineQrBadge}
              </div>
            </div>
          );
        }

        // Demo 3 style: Sharp rectangular table box with top header divider
        if (campaign.is === 'table-press') {
          const fittedInfo = fitInfoBoxFontSize(allStandardLines, infoBox, ar, campaign.fz.info ?? 2.15, {
            hPadU: 2.4 + qrAddonW,
            extraVerticalU: 2.5,
            lineHeight: 1.28,
            minFz: 1.0,
          });
          return (
            <div
              style={{
                fontSize: fsVal(fittedInfo),
                border: `1.5px solid ${ac}`,
                lineHeight: 1.28,
              }}
              className="w-full h-full bg-white text-black overflow-hidden flex flex-col"
            >
              <div
                style={{
                  borderBottom: `1.3px solid ${ac}`,
                  padding: `${u(0.45)} ${u(0.95)}`,
                }}
                className="font-bold shrink-0"
              >
                <div className="break-words">ভোট কেন্দ্রঃ {effectiveCenter}</div>
                <div className="flex items-start justify-between gap-2">
                  <span className="break-words min-w-0">এলাকাঃ {effectiveArea}</span>
                  <span className="shrink-0">ওয়ার্ডঃ {effectiveWard}</span>
                </div>
              </div>
              <div
                style={{ padding: `${u(0.45)} ${u(0.9)}`, gap: u(0.75) }}
                className="flex-1 min-h-0 overflow-hidden flex items-stretch font-medium"
              >
                <div className="flex-1 min-w-0 flex flex-col justify-evenly">
                  <div className="break-words font-bold tabular-nums">{slNameLine}</div>
                  <div className="break-words">
                    ভোটার নং: <span className="font-bold tabular-nums">{val(voter.no)}</span>
                  </div>
                  <div className="break-words">{fatherLine}</div>
                  <div className="break-words">{motherLine}</div>
                  <div className="break-words tabular-nums">{jobLine}</div>
                  <div className="break-words">{addrLine}</div>
                </div>
                {inlineQrBadge}
              </div>
            </div>
          );
        }

        if (campaign.is === 'rows') {
          const rowJobDob = [val(voter.job), val(voter.dob)].filter(Boolean).join(' · ');
          const centerDisplay = effectiveCenter || effectiveArea || '';
          const centerWithWard =
            centerDisplay && effectiveWard
              ? `${centerDisplay} (ওয়ার্ড: ${effectiveWard})`
              : centerDisplay || (effectiveWard ? `ওয়ার্ড: ${effectiveWard}` : '');
          const rows: [string, string][] = [
            ['ভোটারের নাম', val(voter.name)],
            ['ভোটার নং', val(voter.no)],
            ['পিতা/স্বামী', val(voter.father)],
            ['মাতা', val(voter.mother)],
            ['পেশা ও জন্ম', rowJobDob],
            ...(voter.addr || campaign.blank ? [['ঠিকানা', val(voter.addr)] as [string, string]] : []),
            ['ভোট কেন্দ্র', centerWithWard],
          ];
          const fittedRows = fitInfoBoxFontSize(
            rows.map(([, v]) => `ভোটারের নাম : ${v}`),
            infoBox,
            ar,
            (campaign.fz.info ?? 2.8) * 0.92,
            { hPadU: 3.0 + qrAddonW, extraVerticalU: 4.4, lineHeight: 1.24, minFz: 1.05 }
          );
          return (
            <div
              style={{
                fontSize: fsVal(fittedRows),
                gap: u(0.28),
              }}
              className="w-full h-full flex flex-col overflow-hidden text-black"
            >
              <div
                style={{
                  border: `1.4px solid ${ac}`,
                  borderRadius: '999px',
                  padding: `${u(0.12)} ${u(2)}`,
                }}
                className="self-center bg-slate-100 font-extrabold text-center leading-tight shrink-0"
              >
                ভোটারের স্লিপ {voter.sl && !campaign.blank ? `· নং ${voter.sl}` : ''}
              </div>
              <div style={{ gap: u(0.75) }} className="flex-1 min-h-0 flex items-stretch">
                <div style={{ gap: u(0.28) }} className="flex-1 min-w-0 flex flex-col">
                  {rows.map(([label, value], i) => (
                    <div key={i} className="flex-1 flex items-stretch min-h-0">
                      <span
                        style={{
                          flex: '0 0 34%',
                          backgroundColor: isBw ? '#1f2937' : ac,
                          color: '#ffffff',
                          padding: `0 ${u(0.7)}`,
                        }}
                        className="font-bold flex items-center leading-[1.18] whitespace-nowrap"
                      >
                        {label} :
                      </span>
                      <em
                        style={{
                          flex: 1,
                          fontStyle: 'normal',
                          backgroundColor: i % 2 === 0 ? '#ffffff' : '#f3f4f6',
                          padding: `0 ${u(0.7)}`,
                          borderBottom: '1px solid #cbd5e1',
                          borderRight: '1px solid #cbd5e1',
                          borderTop: i === 0 ? '1px solid #cbd5e1' : 'none',
                        }}
                        className="flex items-center font-semibold leading-[1.18] min-w-0 break-words"
                      >
                        {value}
                      </em>
                    </div>
                  ))}
                </div>
                {inlineQrBadge}
              </div>
            </div>
          );
        }

        if (campaign.is === 'compact') {
          const compactLines = [
            `কেন্দ্র: ${effectiveCenter} ওয়ার্ড: ${effectiveWard}`,
            slNameLine,
            voterNoLine,
            `${fatherLine} ${motherLine}`,
            `${val(voter.job)} ${val(voter.dob)}`,
            addrLine,
          ];
          const fittedCompact = fitInfoBoxFontSize(compactLines, infoBox, ar, campaign.fz.info ?? 2.15, {
            hPadU: 2.0 + qrAddonW,
            extraVerticalU: 2.2,
            lineHeight: 1.24,
            minFz: 1.0,
          });
          return (
            <div
              style={{
                fontSize: fsVal(fittedCompact),
                border: `1.5px solid ${ac}`,
                padding: u(0.75),
                lineHeight: 1.24,
              }}
              className="w-full h-full bg-white text-black overflow-hidden flex flex-col justify-between"
            >
              <div
                style={{
                  borderBottom: `1.3px solid ${ac}`,
                  paddingBottom: u(0.3),
                  marginBottom: u(0.3),
                }}
                className="font-extrabold flex items-start justify-between gap-2 shrink-0"
              >
                <span className="break-words min-w-0">কেন্দ্র: {effectiveCenter}</span>
                <span className="shrink-0">ওয়ার্ড: {effectiveWard}</span>
              </div>
              <div style={{ gap: u(0.7) }} className="flex-1 min-h-0 flex items-stretch">
                <div className="grid grid-cols-2 gap-x-2 gap-y-0.5 flex-1 min-w-0 content-between">
                  <div className="col-span-2 break-words">
                    <b>{voter.sl && !campaign.blank ? `${voter.sl}. ` : ''}নাম:</b> {val(voter.name)}
                  </div>
                  <div className="col-span-2 break-words">
                    <b>ভোটার নং:</b> <span className="tabular-nums">{val(voter.no)}</span>
                  </div>
                  <div className="break-words">
                    <b>পিতা:</b> {val(voter.father)}
                  </div>
                  <div className="break-words">
                    <b>মাতা:</b> {val(voter.mother)}
                  </div>
                  <div className="break-words">
                    <b>পেশা:</b> {val(voter.job)}
                  </div>
                  <div className="break-words">
                    <b>জন্ম:</b> <span className="tabular-nums">{val(voter.dob)}</span>
                  </div>
                  <div className="col-span-2 break-words">
                    <b>ঠিকানা:</b> {val(voter.addr)}
                  </div>
                </div>
                {inlineQrBadge}
              </div>
            </div>
          );
        }

        // Default 'lines'
        const fittedLines = fitInfoBoxFontSize(allStandardLines, infoBox, ar, campaign.fz.info ?? 2.6, {
          hPadU: 2.4 + qrAddonW,
          extraVerticalU: 2.8,
          lineHeight: 1.3,
          minFz: 1.05,
        });
        return (
          <div
            style={{
              fontSize: fsVal(fittedLines),
              border: `1.8px solid ${ac}`,
              padding: u(0.95),
              lineHeight: 1.3,
            }}
            className="w-full h-full bg-white text-black overflow-hidden flex flex-col justify-between"
          >
            <div
              style={{
                borderBottom: `1.4px solid ${ac}`,
                marginBottom: u(0.4),
                paddingBottom: u(0.4),
              }}
              className="font-extrabold shrink-0 break-words"
            >
              ভোট কেন্দ্র: {effectiveCenter}
              <br />
              এলাকা: {effectiveArea} &nbsp;·&nbsp; ওয়ার্ড: {effectiveWard}
            </div>
            <div style={{ gap: u(0.8) }} className="flex-1 min-h-0 flex items-stretch">
              <div className="flex-1 min-w-0 flex flex-col justify-evenly">
                <div className="break-words tabular-nums">
                  <b>
                    {val(voter.sl)}
                    {voter.sl && !campaign.blank ? '. ' : ''}নাম:
                  </b>{' '}
                  {val(voter.name)}
                </div>
                <div className="break-words">
                  <b>ভোটার নং:</b> <span className="tabular-nums">{val(voter.no)}</span>
                </div>
                <div className="break-words">
                  <b>পিতা/স্বামী:</b> {val(voter.father)}
                </div>
                <div className="break-words">
                  <b>মাতা:</b> {val(voter.mother)}
                </div>
                <div className="break-words">
                  <b>পেশা:</b> {val(voter.job)} &nbsp; <b>জন্ম:</b>{' '}
                  <span className="tabular-nums">{val(voter.dob)}</span>
                </div>
                <div className="break-words">
                  <b>ঠিকানা:</b> {val(voter.addr)}
                </div>
              </div>
              {inlineQrBadge}
            </div>
          </div>
        );
      }

      default:
        return null;
    }
  };

  return (
    <div
      ref={containerRef}
      onClick={(e) => {
        if (onSelect && e.target === containerRef.current) {
          onSelect(null);
        }
      }}
      style={
        {
          '--u': unitValue,
          '--ac': ac,
          width: widthStyle,
          height: heightStyle,
          border: showSlipBorder ? `1.6px solid ${ac}` : 'none',
          fontFamily: "'Noto Sans Bengali', 'Hind Siliguri', 'Plus Jakarta Sans', sans-serif",
        } as React.CSSProperties
      }
      className={`relative bg-white text-black overflow-hidden select-none ${className}`}
    >
      {/* Signature S-Curve Backdrop for Curved Right / Curved Left templates */}
      {(frameStyle === 'curved-right' || frameStyle === 'curved-left') && (
        <svg
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          className="absolute inset-0 w-full h-full pointer-events-none z-0"
        >
          {frameStyle === 'curved-right' ? (
            <>
              <polygon
                points="68,0 100,0 100,100 77,100 73.8,86 70.6,72 70.9,56 74.1,40 75.7,26 72.5,12"
                fill={isBw ? '#e7eaef' : `${ac}18`}
              />
              <polyline
                points="68,0 72.5,12 75.7,26 74.1,40 70.9,56 70.6,72 73.8,86 77,100"
                fill="none"
                stroke={ac}
                strokeWidth="0.9"
              />
            </>
          ) : (
            <>
              <polygon
                points="0,0 32,0 27.5,12 24.3,26 25.9,40 29.1,56 29.4,72 26.2,86 23,100 0,100"
                fill={isBw ? '#e7eaef' : `${ac}18`}
              />
              <polyline
                points="32,0 27.5,12 24.3,26 25.9,40 29.1,56 29.4,72 26.2,86 23,100"
                fill="none"
                stroke={ac}
                strokeWidth="0.9"
              />
            </>
          )}
        </svg>
      )}

      {/* Double Inner Frame Option */}
      {frameStyle === 'double' && (
        <div
          style={{ borderColor: ac }}
          className="absolute inset-[2px] border pointer-events-none z-30"
        />
      )}

      {/* Ornate Corner Press Brackets + Inner Hairline */}
      {frameStyle === 'ornate-corners' && (
        <>
          <div
            style={{ borderColor: ac }}
            className="absolute inset-[2px] border pointer-events-none z-20 opacity-85"
          />
          <span style={{ borderColor: ac }} className="absolute top-[1px] left-[1px] w-[14px] h-[14px] border-t-[3px] border-l-[3px] pointer-events-none z-30" />
          <span style={{ borderColor: ac }} className="absolute top-[1px] right-[1px] w-[14px] h-[14px] border-t-[3px] border-r-[3px] pointer-events-none z-30" />
          <span style={{ borderColor: ac }} className="absolute bottom-[1px] left-[1px] w-[14px] h-[14px] border-b-[3px] border-l-[3px] pointer-events-none z-30" />
          <span style={{ borderColor: ac }} className="absolute bottom-[1px] right-[1px] w-[14px] h-[14px] border-b-[3px] border-r-[3px] pointer-events-none z-30" />
        </>
      )}

      {/* Diagonal Geometric Press Accent */}
      {frameStyle === 'diagonal-accent' && (
        <svg
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          className="absolute inset-0 w-full h-full pointer-events-none z-0"
        >
          <polygon points="0,0 16,0 0,24" fill={ac} />
          <polygon points="100,100 84,100 100,76" fill={ac} />
          <polygon points="16,0 21,0 0,31 0,24" fill={isBw ? '#9ca3af' : `${ac}55`} />
        </svg>
      )}

      {/* Classic Bangladeshi Press Left Rail Spine */}
      {frameStyle === 'side-spine' && (
        <div
          style={{ backgroundColor: ac }}
          className="absolute left-0 top-0 bottom-0 w-[1.8%] pointer-events-none z-20"
        />
      )}

      {/* Bottom Solid Strip Accent if bottom-strip frame selected without foot element */}
      {frameStyle === 'bottom-strip' && !campaign.layout.foot && (
        <div
          style={{ backgroundColor: ac }}
          className="absolute left-0 right-0 bottom-0 h-[4.5%] pointer-events-none z-20"
        />
      )}

      {ELEMENT_ORDER.map((key) => {
        const box = campaign.layout[key];
        if (!box) return null;
        if (key === 'qr' && !showQr) return null;

        const isSel = Boolean(onSelect) && selectedKey === key;
        const zLayer = key === 'photo' ? 'z-[1]' : 'z-[4]';
        return (
          <div
            key={key}
            onPointerDown={(e) => handlePointerDown(e, key)}
            style={{
              left: `${box[0]}%`,
              top: `${box[1]}%`,
              width: `${box[2]}%`,
              height: `${box[3]}%`,
              touchAction: editable ? 'none' : 'auto',
            }}
            className={`absolute overflow-hidden ${zLayer} ${
              editable ? 'cursor-move' : onSelect ? 'cursor-pointer' : ''
            } ${
              editable
                ? isSel
                  ? 'outline-2 outline-indigo-600 z-20'
                  : 'outline-1 outline-dashed outline-indigo-400/70 hover:outline-indigo-600 z-10'
                : isSel
                ? 'outline-1 outline-emerald-600/80 z-20'
                : ''
            }`}
          >
            {renderElementContent(key)}
            {editable && (
              <div
                data-resize="true"
                title="Drag to resize"
                className={`absolute right-0 bottom-0 w-3 h-3 cursor-nwse-resize z-30 ${
                  isSel ? 'bg-indigo-600' : 'bg-indigo-500/70 hover:bg-indigo-600'
                }`}
              />
            )}
          </div>
        );
      })}

      {/* Center Snap Guides */}
      {editable && guideX !== null && (
        <div
          style={{ left: `${guideX}%` }}
          className="absolute top-0 bottom-0 w-px bg-rose-500 pointer-events-none z-40"
        />
      )}
      {editable && guideY !== null && (
        <div
          style={{ top: `${guideY}%` }}
          className="absolute left-0 right-0 h-px bg-rose-500 pointer-events-none z-40"
        />
      )}
    </div>
  );
};
