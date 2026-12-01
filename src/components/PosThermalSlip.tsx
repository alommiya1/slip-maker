import React from 'react';
import { CampaignState, Voter } from '../types/voter';
import { buildVoterQrPayload, QrCodeSvg, SAMPLE_VOTER } from './SlipRenderer';

interface PosThermalSlipProps {
  campaign: CampaignState;
  voter?: Voter;
  widthMm: 58 | 80;
}

export const PosThermalSlip: React.FC<PosThermalSlipProps> = ({
  campaign,
  voter = SAMPLE_VOTER,
  widthMm,
}) => {
  const effectiveCenter = (voter.center || '').trim() || (campaign.center || '').trim();
  const effectiveArea = (voter.area || voter.union || '').trim() || (campaign.area || '').trim();
  const effectiveWard = (voter.ward || '').trim() || (campaign.ward || '').trim();

  const qrPayload =
    campaign.qrMode === 'custom' && campaign.qrValue.trim()
      ? campaign.qrValue.trim()
      : buildVoterQrPayload(voter, effectiveCenter, effectiveArea, effectiveWard, campaign.blank);

  const isNarrow = widthMm === 58;
  const contentWidthMm = isNarrow ? 54 : 74;

  return (
    <div
      style={{
        width: `${contentWidthMm}mm`,
        fontFamily: "'Noto Sans Bengali', 'Hind Siliguri', sans-serif",
      }}
      className="bg-white text-black mx-auto p-1.5 leading-snug select-none"
    >
      {/* Top Prayer / Header */}
      {campaign.txt.hdr && (
        <div className="text-center font-bold border-b border-black pb-0.5 mb-1 text-[9px]">
          {campaign.txt.hdr}
        </div>
      )}

      {/* Election & Candidate Branding Block */}
      <div className="flex items-center gap-1.5 border-b border-dashed border-black pb-1.5 mb-1.5">
        {campaign.img.photo && (
          <img
            src={campaign.img.photo}
            alt={campaign.txt.name}
            style={{ filter: 'grayscale(100%) contrast(1.25)' }}
            className={`${isNarrow ? 'w-10 h-12' : 'w-12 h-14'} object-cover border border-black shrink-0`}
          />
        )}
        <div className="flex-1 min-w-0 text-center">
          {campaign.txt.elec && (
            <div className="text-[8.5px] font-bold leading-tight">{campaign.txt.elec}</div>
          )}
          {campaign.txt.pos && (
            <div className="inline-block bg-black text-white px-1.5 py-0.5 text-[8.5px] font-extrabold mt-0.5">
              {campaign.txt.pos}
            </div>
          )}
          <div className={`${isNarrow ? 'text-[11px]' : 'text-[13px]'} font-black leading-tight mt-0.5`}>
            {campaign.txt.name}
          </div>
          {campaign.txt.slogan && (
            <div className="text-[8.5px] font-bold leading-tight mt-0.5">
              {campaign.txt.slogan}
            </div>
          )}
        </div>
        {campaign.img.symbol && (
          <img
            src={campaign.img.symbol}
            alt={campaign.symbolName || 'Symbol'}
            style={{ filter: 'grayscale(100%) contrast(1.3)' }}
            className={`${isNarrow ? 'w-10 h-10' : 'w-12 h-12'} object-contain shrink-0`}
          />
        )}
      </div>

      {/* Voting Center & Area */}
      <div className="border border-black p-1 mb-1.5 text-[9px]">
        <div className="font-extrabold">
          কেন্দ্রঃ {effectiveCenter || '—'}
        </div>
        <div className="flex justify-between gap-1 font-bold mt-0.5">
          <span>এলাকাঃ {effectiveArea || '—'}</span>
          <span className="shrink-0">ওয়ার্ডঃ {effectiveWard || '—'}</span>
        </div>
      </div>

      {/* Voter Information */}
      <div className="space-y-0.5 text-[9.5px] border-b border-dashed border-black pb-1.5 mb-1.5">
        <div className="font-extrabold text-[10.5px]">
          {voter.sl && !campaign.blank ? `${voter.sl}. ` : ''}নাম: {campaign.blank ? '' : voter.name}
        </div>
        <div className="font-extrabold tabular-nums text-[10.5px]">
          ভোটার নং: {campaign.blank ? '' : voter.no}
        </div>
        <div>পিতা/স্বামী: {campaign.blank ? '' : voter.father}</div>
        <div>মাতা: {campaign.blank ? '' : voter.mother}</div>
        <div className="tabular-nums">
          পেশা: {campaign.blank ? '' : voter.job} · জন্ম: {campaign.blank ? '' : voter.dob}
        </div>
        <div>ঠিকানা: {campaign.blank ? '' : voter.addr}</div>
      </div>

      {/* Machine-Readable QR + Footer */}
      <div className="flex items-center gap-2">
        {campaign.qrEnabled !== false && (
          <div className={`${isNarrow ? 'w-12 h-12' : 'w-14 h-14'} border border-black p-0.5 shrink-0 bg-white`}>
            <QrCodeSvg value={qrPayload} />
          </div>
        )}
        <div className="flex-1 min-w-0 text-[8.5px] font-bold leading-tight">
          {campaign.txt.foot || 'অনুরোধক্রমে, আপনার মূল্যবান ভোট প্রদান করুন।'}
        </div>
      </div>

      <div className="text-center text-[8px] mt-1.5 pt-1 border-t border-dotted border-black">
        — পোলিং বুথ ডিজিটাল স্লিপ —
      </div>
    </div>
  );
};
