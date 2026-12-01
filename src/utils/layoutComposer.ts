import {
  CampaignState,
  ElementBox,
  ElementStyleOverride,
  LayoutMap,
  LayoutPlacementPrefs,
  SlipElementKey,
} from '../types/voter';

export const DEFAULT_PLACEMENT: LayoutPlacementPrefs = {
  photoSide: 'left',
  symbolPos: 'right',
  textAlign: 'center',
  hdrPos: 'center',
  sloganPos: 'middle',
  footPos: 'bottom',
};

export function inferPlacementFromCampaign(c: CampaignState): LayoutPlacementPrefs {
  if (c.placement) return c.placement;
  const L = c.layout;
  let photoSide: LayoutPlacementPrefs['photoSide'] = 'none';
  if (L.photo) {
    const cx = L.photo[0] + L.photo[2] / 2;
    if (L.photo[2] >= 28 && cx > 35 && cx < 65 && L.photo[1] < 30) photoSide = 'top';
    else photoSide = cx < 50 ? 'left' : 'right';
  }

  let symbolPos: LayoutPlacementPrefs['symbolPos'] = 'none';
  if (L.symbol) {
    const cx = L.symbol[0] + L.symbol[2] / 2;
    const cy = L.symbol[1] + L.symbol[3] / 2;
    if (cy > 52) symbolPos = cx < 50 ? 'bottom-left' : 'bottom-right';
    else symbolPos = cx < 50 ? 'left' : 'right';
  }

  const hdrAlign = c.elStyles.hdr?.align;
  const hdrPos: LayoutPlacementPrefs['hdrPos'] = L.hdr
    ? hdrAlign === 'left'
      ? 'left'
      : hdrAlign === 'right'
      ? 'right'
      : 'center'
    : 'none';

  const sloganPos: LayoutPlacementPrefs['sloganPos'] = !L.slogan
    ? 'none'
    : L.slogan[1] > 72
    ? 'bottom'
    : L.slogan[1] < 28
    ? 'top'
    : 'middle';

  return {
    photoSide,
    symbolPos,
    textAlign: c.elStyles.name?.align || 'center',
    hdrPos,
    sloganPos,
    footPos: L.foot ? 'bottom' : 'none',
  };
}

/**
 * Computes clean, non-overlapping Bangladeshi election slip coordinates
 * from directional instructions (Left / Right / Top / Bottom / Center),
 * adapting cleanly between Portrait (ar < 1.15) and Landscape (ar >= 1.15).
 */
export function composeBanglaSlipLayout(
  campaign: CampaignState,
  prefs: LayoutPlacementPrefs
): {
  layout: LayoutMap;
  elStyles: Partial<Record<SlipElementKey, ElementStyleOverride>>;
  frameStyle: CampaignState['frameStyle'];
} {
  const isPortrait = campaign.ar < 1.15;
  const nextLayout: LayoutMap = {};
  const nextStyles: Partial<Record<SlipElementKey, ElementStyleOverride>> = {
    ...campaign.elStyles,
  };

  let nextFrame = campaign.frameStyle || 'standard';
  if (nextFrame === 'curved-right' && prefs.photoSide === 'left') {
    nextFrame = 'curved-left';
  } else if (nextFrame === 'curved-left' && prefs.photoSide === 'right') {
    nextFrame = 'curved-right';
  }

  const footH = prefs.footPos === 'bottom' ? (isPortrait ? 4.5 : 6.5) : 0;
  const bottomLimit = 98 - (footH > 0 ? footH + 1 : 0);

    const spineLeftPad = nextFrame === 'side-spine' ? 3.2 : 2.5;

    if (isPortrait) {
      // PORTRAIT ARCHITECTURE (like Demo 1)
      let curY = 2;
      if (prefs.hdrPos !== 'none') {
        const hdrW = prefs.hdrPos === 'center' ? 52 : 44;
        const hdrX =
          prefs.hdrPos === 'left'
            ? spineLeftPad
            : prefs.hdrPos === 'right'
            ? 97.5 - hdrW
            : (100 - hdrW) / 2;
        nextLayout.hdr = [hdrX, curY, hdrW, 4.8];
        nextStyles.hdr = { ...nextStyles.hdr, align: prefs.hdrPos };
        curY += 5.6;
      }

      if (prefs.photoSide === 'top') {
        nextLayout.photo = [35, curY, 30, 22];
        curY += 23.2;
        nextLayout.elec = [spineLeftPad, curY, 97.5 - spineLeftPad, 7.6];
        curY += 8.2;
        nextLayout.pos = [22, curY, 56, 5.2];
        curY += 6;
        nextLayout.name = [spineLeftPad, curY, 97.5 - spineLeftPad, 8.0];
        curY += 8.8;

        const infoBottom = prefs.sloganPos === 'bottom' ? bottomLimit - 9 : bottomLimit;
        const rowAvailW = 97.5 - spineLeftPad;
        if (prefs.symbolPos !== 'none') {
          const symOnLeft = prefs.symbolPos === 'left' || prefs.symbolPos === 'bottom-left';
          nextLayout.symbol = [
            symOnLeft ? spineLeftPad : 71,
            curY + 1,
            26,
            Math.min(26, infoBottom - curY - 2),
          ];
          nextLayout.info = [symOnLeft ? spineLeftPad + 28 : spineLeftPad, curY, rowAvailW - 28, infoBottom - curY];
        } else {
          nextLayout.info = [spineLeftPad, curY, rowAvailW, infoBottom - curY];
        }

        if (prefs.sloganPos === 'middle' || prefs.sloganPos === 'top') {
          const infoBox = nextLayout.info;
          if (infoBox) {
            nextLayout.slogan = [infoBox[0], curY, infoBox[2], 7.5];
            infoBox[1] += 8.5;
            infoBox[3] = Math.max(20, infoBox[3] - 8.5);
          }
        } else if (prefs.sloganPos === 'bottom') {
          nextLayout.slogan = [spineLeftPad, infoBottom + 1.2, rowAvailW, 7.5];
        }
      } else {
        // Top full-width election + position strip (like Demo 1)
        const fullW = 97.5 - spineLeftPad;
        nextLayout.elec = [spineLeftPad, curY, fullW, 8.5];
        curY += 9.0;
        nextLayout.pos = [20, curY, 60, 5.2];
        curY += 6.2;

        const heroH = 30.5;
        const hasPhoto = prefs.photoSide !== 'none';
        const photoOnLeft = prefs.photoSide === 'left';
        const photoW = hasPhoto ? 34 : 0;
        const contentX = hasPhoto ? (photoOnLeft ? spineLeftPad + photoW + 2 : spineLeftPad) : spineLeftPad;
        const contentW = hasPhoto ? fullW - photoW - 2 : fullW;

        if (hasPhoto) {
          nextLayout.photo = [photoOnLeft ? spineLeftPad : 97.5 - photoW, curY, photoW, heroH];
        }

        nextLayout.name = [contentX, curY + 0.5, contentW, 8.2];
        const subY = curY + 9.8;
        const subH = heroH - 10.5;

        if (prefs.symbolPos !== 'none') {
          const symLeft = prefs.symbolPos === 'left' || prefs.symbolPos === 'bottom-left';
          const symW = Math.min(27, Math.round(contentW * 0.44));
          const symX = symLeft ? contentX : contentX + contentW - symW;
          const slogX = symLeft ? contentX + symW + 2 : contentX;
          const slogW = contentW - symW - 2;

          nextLayout.symbol = [symX, subY, symW, subH];
          if (prefs.sloganPos === 'middle' || prefs.sloganPos === 'top') {
            nextLayout.slogan = [slogX, subY + 1.5, slogW, subH - 3];
          }
        } else if (prefs.sloganPos === 'middle' || prefs.sloganPos === 'top') {
          nextLayout.slogan = [contentX, subY + 1.5, contentW, subH - 3];
        }

        curY += heroH + 1.8;

        const infoBottom = prefs.sloganPos === 'bottom' ? bottomLimit - 8.5 : bottomLimit;
        nextLayout.info = [spineLeftPad, curY, fullW, Math.max(22, infoBottom - curY)];

        if (prefs.sloganPos === 'bottom') {
          nextLayout.slogan = [spineLeftPad, infoBottom + 1.2, fullW, 7];
        }
      }
    } else {
      // LANDSCAPE ARCHITECTURE (like Demo 2 & Demo 3)
      const isCurvedPhoto =
        (nextFrame === 'curved-right' && prefs.photoSide === 'right') ||
        (nextFrame === 'curved-left' && prefs.photoSide === 'left');

      const hasPhoto = prefs.photoSide !== 'none';
      const photoOnLeft = prefs.photoSide === 'left';
      const photoOnRight = prefs.photoSide === 'right';
      const photoW = hasPhoto ? (isCurvedPhoto ? 32 : 22) : 0;

      const mainReserve = isCurvedPhoto ? 29.5 : photoW + 1.5;
      const mainX = photoOnLeft ? Math.max(spineLeftPad, mainReserve + 2) : spineLeftPad;
      const mainRight = photoOnRight ? 100 - mainReserve - 1.5 : 97.5;
      const mainW = mainRight - mainX;

      if (hasPhoto) {
        if (isCurvedPhoto) {
          nextLayout.photo = [photoOnRight ? 100 - photoW : 0, 0, photoW, 100];
        } else if (prefs.photoSide === 'top') {
          nextLayout.photo = [41, 2, 18, 26];
        } else {
          const symUnderPhoto =
            (photoOnLeft && (prefs.symbolPos === 'left' || prefs.symbolPos === 'bottom-left')) ||
            (photoOnRight && (prefs.symbolPos === 'right' || prefs.symbolPos === 'bottom-right'));
          nextLayout.photo = [
            photoOnLeft ? spineLeftPad : 97.5 - photoW,
            3,
            photoW,
            symUnderPhoto ? 44 : 56,
          ];
        }
      }

      let topY = 1.6;
      if (prefs.photoSide === 'top') {
        if (prefs.hdrPos !== 'none') {
          nextLayout.hdr = [spineLeftPad, 2, 37, 8.0];
          nextStyles.hdr = { ...nextStyles.hdr, align: 'left' };
        }
        nextLayout.elec = [spineLeftPad, 10.6, 37, 16.8];
        nextLayout.pos = [60, 4, 37.5, 10];
        nextLayout.name = [spineLeftPad, 29.2, 97.5 - spineLeftPad, 12];
        topY = 42.5;
      } else {
        if (prefs.hdrPos !== 'none') {
          const hw = Math.min(48, mainW * 0.72);
          const hx =
            prefs.hdrPos === 'left'
              ? mainX
              : prefs.hdrPos === 'right'
              ? mainRight - hw
              : mainX + (mainW - hw) / 2;
          nextLayout.hdr = [hx, topY, hw, 8.0];
          nextStyles.hdr = { ...nextStyles.hdr, align: prefs.hdrPos };
          topY += 8.6;
        }

        const posW = Math.min(25, Math.max(21.5, Math.round(mainW * 0.33)));
        const elecW = Math.max(35, mainW - posW - 1.5);
        nextLayout.elec = [mainX, topY, elecW, 12];
        nextLayout.pos = [mainX + elecW + 1.5, topY + 0.8, posW, 10.2];
        topY += 12.8;

        nextLayout.name = [mainX, topY, mainW, 12.5];
        topY += 13.8;
      }

      const bodyBottom =
        prefs.sloganPos === 'bottom' || prefs.footPos === 'bottom' ? 97.5 - 10.2 : 97.5;

      if (prefs.symbolPos === 'none') {
        nextLayout.info = [mainX, topY, mainW, Math.max(32, bodyBottom - topY)];
      } else {
        const symUnderLeftPhoto =
          !isCurvedPhoto &&
          photoOnLeft &&
          (prefs.symbolPos === 'left' || prefs.symbolPos === 'bottom-left');
        const symUnderRightPhoto =
          !isCurvedPhoto &&
          photoOnRight &&
          (prefs.symbolPos === 'right' || prefs.symbolPos === 'bottom-right');

        if (symUnderLeftPhoto) {
          nextLayout.symbol = [spineLeftPad, 48.5, photoW, prefs.sloganPos === 'middle' ? 30 : 37];
          if (prefs.sloganPos === 'middle') {
            nextLayout.slogan = [spineLeftPad, 79.5, photoW, 16];
          }
          nextLayout.info = [mainX, topY, mainW, Math.max(32, bodyBottom - topY)];
        } else if (symUnderRightPhoto) {
          nextLayout.symbol = [
            97.5 - photoW,
            48.5,
            photoW,
            prefs.sloganPos === 'middle' ? 30 : 37,
          ];
          if (prefs.sloganPos === 'middle') {
            nextLayout.slogan = [97.5 - photoW, 79.5, photoW, 16];
          }
          nextLayout.info = [mainX, topY, mainW, Math.max(32, bodyBottom - topY)];
        } else {
          const symOnLeftSide = prefs.symbolPos === 'left' || prefs.symbolPos === 'bottom-left';
          const symW = 18.5;
          const symX = symOnLeftSide ? mainX : mainRight - symW;
          const infoX = symOnLeftSide ? mainX + symW + 1.8 : mainX;
          const infoW = mainW - symW - 1.8;
          const availBodyH = Math.max(32, bodyBottom - topY);
          const symH = prefs.sloganPos === 'middle' ? Math.round(availBodyH * 0.65) : availBodyH;

          nextLayout.symbol = [symX, topY, symW, symH];
          if (prefs.sloganPos === 'middle') {
            nextLayout.slogan = [
              symX,
              topY + symH + 1.5,
              symW,
              Math.max(12, availBodyH - symH - 1.5),
            ];
          }
          nextLayout.info = [infoX, topY, infoW, availBodyH];
        }
      }

      if (prefs.sloganPos === 'bottom') {
        const hasFoot = prefs.footPos === 'bottom';
        nextLayout.slogan = [
          mainX,
          bodyBottom + 1,
          hasFoot ? Math.round(mainW * 0.64) : mainW,
          9.2,
        ];
        if (hasFoot) {
          nextLayout.foot = [
            mainX + Math.round(mainW * 0.64) + 1.5,
            bodyBottom + 1,
            mainW - Math.round(mainW * 0.64) - 1.5,
            9.2,
          ];
        }
      } else if (prefs.sloganPos === 'top') {
        const elecBox = nextLayout.elec;
        if (elecBox) {
          nextLayout.slogan = [mainX, topY - 0.5, mainW, 8.2];
          if (nextLayout.info) {
            nextLayout.info[1] += 8.8;
            nextLayout.info[3] = Math.max(24, nextLayout.info[3] - 8.8);
          }
        }
      } else if (prefs.footPos === 'bottom') {
        nextLayout.foot = [mainX, bodyBottom + 1, mainW, 8.8];
      }
    }

    // Apply footer if missed in portrait
    if (isPortrait && prefs.footPos === 'bottom') {
      nextLayout.foot =
        nextFrame === 'bottom-strip'
          ? [0, 95.3, 100, 4.7]
          : [spineLeftPad, 93.8, 97.5 - spineLeftPad, 4.8];
    }

    // Apply QR code in a safe non-overlapping corner if enabled
    if (campaign.qrEnabled) {
      nextLayout.qr = isPortrait ? [82, 76, 15, 16] : [84, 72, 13, 23];
    }

  // Propagate text alignment across text elements
  for (const tk of ['elec', 'pos', 'name', 'slogan', 'foot'] as SlipElementKey[]) {
    nextStyles[tk] = { ...nextStyles[tk], align: prefs.textAlign };
  }

  return {
    layout: nextLayout,
    elStyles: nextStyles,
    frameStyle: nextFrame,
  };
}

/**
 * Clean 1-click directional step or snap-to-edge for a single selected element
 * without needing mouse drag-and-drop.
 */
export function moveBoxByDirection(
  box: ElementBox,
  dir: 'left' | 'right' | 'up' | 'down' | 'center-x' | 'full-w',
  step = 3
): ElementBox {
  let [x, y, w, h] = box;
  if (dir === 'left') x = Math.max(0, Number((x - step).toFixed(2)));
  else if (dir === 'right') x = Math.min(100 - w, Number((x + step).toFixed(2)));
  else if (dir === 'up') y = Math.max(0, Number((y - step).toFixed(2)));
  else if (dir === 'down') y = Math.min(100 - h, Number((y + step).toFixed(2)));
  else if (dir === 'center-x') x = Number(((100 - w) / 2).toFixed(2));
  else if (dir === 'full-w') {
    x = 2;
    w = 96;
  }
  return [x, y, w, h];
}
