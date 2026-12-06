import { jsPDF } from 'jspdf';
import { Customer, JobProject, PrintSettings, SystemConstants } from '../types';
import {
  resolvePrepOptionScopeText,
  cleanOptionalSpec,
  computeRoomExactGallons,
  computeProjectPaintGallons,
  computeRepairLineTotal,
  computeRepairsBreakdown,
  isRepairFlatPriced,
  formatRepairHours,
  formatRepairsSubtotalMeta,
  formatExactGallons,
  resolveEffectivePaintPricePerGal,
  applySnapshotToJobForPdf,
  getLocalTodayIso,
  getCustomerPipelineStage,
  PIPELINE_STAGE_META,
  getEstimateSnapshot,
  getFinalBillSnapshot,
  computeSnapshotTotals,
  normalizePipelineStage,
  formatScheduledDate,
} from './projectHelpers';
import { KRUEGER_BUSINESS_CARD, getQrMatrix } from './businessCard';
import { AnnualTaxReportData, TAX_MILEAGE_ORIGIN, formatIrsRate } from './annualTaxReport';

export interface GeneratedPdfResult {
  doc: jsPDF;
  blob: Blob;
  blobUrl: string;
  dataUrl: string;
  fileName: string;
  grossTotal: number;
  balanceDue: number;
}

// Krueger Painting official logo SVG
const KRUEGER_OFFICIAL_LOGO_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 300" width="300" height="300"><circle cx="150" cy="150" r="142" fill="#3b2b1d"/><circle cx="150" cy="150" r="136" fill="#f4c430"/><circle cx="150" cy="150" r="128" fill="none" stroke="#3b2b1d" stroke-width="3"/><text x="150" y="125" font-family="'Impact', 'Arial Black', sans-serif" font-size="25" font-weight="900" fill="#231709" text-anchor="middle" letter-spacing="1">KRUEGER PAINTING</text><text x="150" y="152" font-family="'Arial', sans-serif" font-size="10" font-weight="800" fill="#231709" text-anchor="middle" letter-spacing="0.5">INTERIOR &amp; EXTERIOR PAINTING</text><text x="150" y="166" font-family="'Arial', sans-serif" font-size="10" font-weight="800" fill="#231709" text-anchor="middle" letter-spacing="0.5">PRESSURE WASHING &amp; MORE</text><text x="150" y="188" font-family="'Arial', sans-serif" font-size="9" font-weight="800" fill="#231709" text-anchor="middle" letter-spacing="0.8">CALL OR TEXT</text><text x="150" y="212" font-family="'Impact', 'Arial Black', sans-serif" font-size="22" font-weight="900" fill="#231709" text-anchor="middle">(262) 443-1199</text><g transform="translate(48,138) rotate(-22)"><path d="M0,35 L16,35 L12,12 L4,12 Z" fill="#b0c4de"/><path d="M2,12 L14,12 L11,0 L5,0 Z" fill="#231709"/><path d="M-2,35 Q8,52 18,35 Z" fill="#231709"/></g><g transform="translate(236,138) rotate(22)"><path d="M-16,35 L0,35 L-4,12 L-12,12 Z" fill="#b0c4de"/><path d="M-14,12 L-2,12 L-5,0 L-11,0 Z" fill="#231709"/><path d="M-18,35 Q-8,52 2,35 Z" fill="#231709"/></g></svg>`;

let cachedLogoPng: string | null = null;
const circularLogoCache = new Map<string, string>();

/**
 * Renders any image/SVG data URL onto a transparent RGBA canvas clipped strictly to a circle,
 * completely eliminating any square white bounding box or white padding against dark PDF headers.
 */
async function clipImageToTransparentCirclePng(srcUrl: string, size = 600): Promise<string> {
  const cached = circularLogoCache.get(srcUrl);
  if (cached) return cached;

  return new Promise((resolve) => {
    try {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve('');
          return;
        }
        // Strictly transparent canvas background
        ctx.clearRect(0, 0, size, size);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';

        // Circular clipping mask (border-radius: 50% equivalent)
        const radius = size / 2 - 2;
        ctx.save();
        ctx.beginPath();
        ctx.arc(size / 2, size / 2, radius, 0, Math.PI * 2);
        ctx.closePath();
        ctx.clip();

        // Center-crop to square (cover) so circular logos fill the circle with zero white corners
        const minDim = Math.min(img.width, img.height);
        const sx = (img.width - minDim) / 2;
        const sy = (img.height - minDim) / 2;
        ctx.drawImage(img, sx, sy, minDim, minDim, 0, 0, size, size);
        ctx.restore();

        const pngDataUrl = canvas.toDataURL('image/png');
        circularLogoCache.set(srcUrl, pngDataUrl);
        resolve(pngDataUrl);
      };
      img.onerror = () => resolve('');
      img.src = srcUrl;
    } catch {
      resolve('');
    }
  });
}

async function getHighResLogoPng(): Promise<string> {
  if (cachedLogoPng) return cachedLogoPng;

  return new Promise((resolve) => {
    try {
      const blob = new Blob([KRUEGER_OFFICIAL_LOGO_SVG], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = () => {
        const size = 600;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.clearRect(0, 0, size, size);
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.save();
          ctx.beginPath();
          ctx.arc(size / 2, size / 2, (142 / 150) * (size / 2), 0, Math.PI * 2);
          ctx.closePath();
          ctx.clip();
          ctx.drawImage(img, 0, 0, size, size);
          ctx.restore();
          cachedLogoPng = canvas.toDataURL('image/png');
          resolve(cachedLogoPng);
        } else {
          resolve('');
        }
        URL.revokeObjectURL(url);
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        resolve('');
      };
      img.src = url;
    } catch {
      resolve('');
    }
  });
}

/**
 * Resolves either a custom uploaded logo (clipped into a transparent circular PNG)
 * or the official high-res circular Krueger Painting seal PNG.
 */
async function resolveCircularTransparentLogoPng(customLogoBase64?: string): Promise<string> {
  let rawLogo = customLogoBase64;
  if (!rawLogo && typeof localStorage !== 'undefined') {
    try {
      const stored = localStorage.getItem('KMaster_Logo');
      if (stored) {
        try {
          rawLogo = JSON.parse(stored);
        } catch {
          rawLogo = stored;
        }
      }
    } catch {
      // ignore
    }
  }

  if (rawLogo) {
    const clipped = await clipImageToTransparentCirclePng(rawLogo, 600);
    if (clipped) return clipped;
  }

  return getHighResLogoPng();
}

export const KRUEGER_PHONE = '(262) 443-1199';
export const KRUEGER_EMAIL = 'krueptg@gmail.com';
export const KRUEGER_WEBSITE = 'kruegerpaintingwi.com';

/**
 * Draws the official Krueger Painting #111111 black-and-yellow header across all generated PDFs
 * (Estimates, Final Bills, Master Records, and Blank Letterheads) with a transparent circular logo
 * and visible phone, email, website (kruegerpaintingwi.com), and street address.
 */
async function drawBrandedBlackHeader(
  doc: jsPDF,
  settings: PrintSettings,
  options: {
    pageWidth: number;
    margin: number;
    docBadge?: string;
    customLogoBase64?: string;
  }
): Promise<number> {
  const { pageWidth, margin, docBadge, customLogoBase64 } = options;
  const rightMargin = pageWidth - margin;
  const headerHeight = 104;

  // Top gold accent edge
  doc.setFillColor(241, 196, 15); // #f1c40f
  doc.rect(0, 0, pageWidth, 4, 'F');

  // Solid #111111 black header background
  doc.setFillColor(17, 17, 17); // #111111
  doc.rect(0, 4, pageWidth, headerHeight - 4, 'F');

  // Bottom bold gold accent stripe
  doc.setFillColor(241, 196, 15); // #f1c40f
  doc.rect(0, headerHeight, pageWidth, 5, 'F');

  // Circular transparent PNG logo (zero white bounding box)
  const logoPng = await resolveCircularTransparentLogoPng(customLogoBase64);
  const logoDiameter = 74;
  let textStartX = margin;

  if (logoPng) {
    try {
      const logoY = 4 + Math.round((headerHeight - 4 - logoDiameter) / 2);
      doc.addImage(logoPng, 'PNG', margin, logoY, logoDiameter, logoDiameter);
      textStartX = margin + logoDiameter + 14;
    } catch {
      textStartX = margin;
    }
  }

  // Brand Name & Motto (Left/Center-Left)
  const rawAddr = (settings.hdr || 'N630 Moraine Dr., Campbellsport, WI 53010').split('|')[0].trim();
  const streetAddress = rawAddr || 'N630 Moraine Dr., Campbellsport, WI 53010';
  const mottoText = (settings.motto || 'Precision & Quality').trim();

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(19);
  doc.setTextColor(241, 196, 15); // #f1c40f
  doc.text('KRUEGER PAINTING', textStartX, 42);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(235, 235, 235);
  doc.text('INTERIOR & EXTERIOR PAINTING  •  PRESSURE WASHING', textStartX, 56);

  if (mottoText) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(8.5);
    doc.setTextColor(185, 185, 185);
    doc.text(`"${mottoText}"`, textStartX, 70);
  }

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(175, 175, 175);
  doc.text(streetAddress, textStartX, 84);

  // Right-Aligned Document Badge (if Estimate/Bill) + Contact Details with Website URL
  let contactStartY = 38;
  if (docBadge) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    const badgeTextW = doc.getTextWidth(docBadge);
    const pillW = Math.max(78, badgeTextW + 18);
    const pillH = 18;
    const pillX = rightMargin - pillW;
    const pillY = 14;

    doc.setFillColor(241, 196, 15);
    doc.roundedRect(pillX, pillY, pillW, pillH, 3, 3, 'F');
    doc.setTextColor(17, 17, 17);
    doc.text(docBadge, pillX + pillW / 2, pillY + 12.5, { align: 'center' });
    contactStartY = 48;
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(241, 196, 15);
  doc.text(KRUEGER_PHONE, rightMargin, contactStartY, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.8);
  doc.setTextColor(255, 255, 255);
  doc.text(KRUEGER_EMAIL, rightMargin, contactStartY + 14, { align: 'right' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.8);
  doc.setTextColor(241, 196, 15);
  doc.text(KRUEGER_WEBSITE, rightMargin, contactStartY + 28, { align: 'right' });

  return headerHeight + 24;
}

/**
 * Generates a 100% Vector PDF using native jsPDF text & geometric instructions.
 * Text is razor-sharp at any zoom level, selectable, searchable, and crystal-clear
 * in Foxit PDF Editor, Adobe Acrobat, and Apple Preview (zero photocopy/raster blurriness).
 */
export async function generateEstimateOrBillPdf(
  customer: Customer,
  rawJob: JobProject,
  type: 'ESTIMATE' | 'BILL' | 'MASTER RECORD',
  settings: PrintSettings,
  constants: SystemConstants,
  customLogoBase64?: string
): Promise<GeneratedPdfResult> {
  // Always read strictly from project.estimate for ESTIMATE and project.finalBill for BILL
  const job = applySnapshotToJobForPdf(rawJob, type);

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'pt',
    format: 'letter', // 612 x 792 pt
  });

  const pageWidth = 612;
  const pageHeight = 792;
  const margin = 40;
  const contentWidth = pageWidth - margin * 2; // 532 pt
  const rightMargin = pageWidth - margin;

  // Financial & paint calculations (sum exact fractional room gallons, then ALWAYS round UP via Math.ceil)
  const spreadRate = constants.spreadRate || 350;
  const repairRate = Math.round(job.repairRate || constants.repairRate || 75);
  let laborOnly = 0;

  (job.rooms || []).forEach((r) => {
    const roomPrice = Math.round(Number(r.r) || 0);
    laborOnly += roomPrice;
  });

  const { roundedTotal: computedPaintGals } = computeProjectPaintGallons(
    job.rooms || [],
    spreadRate
  );

  const repairsBreakdown = computeRepairsBreakdown(job.repairs, repairRate);
  const repairLaborTotal = repairsBreakdown.totalCost;
  const repairsItemMeta = formatRepairsSubtotalMeta(repairsBreakdown, repairRate, {
    compact: true,
  }).replace(' × ', ' @ ');

  const dVal = parseFloat(String(job.disc)) || 0;
  const dType = job.discType || 'PCT';
  const dLabel = job.discLabel || 'Discount';
  const dAmt = dType === 'PCT' ? Math.round(laborOnly * (dVal / 100)) : Math.round(dVal);
  const finalLabor = laborOnly - dAmt;

  const perGalPrice = resolveEffectivePaintPricePerGal(job, constants);
  let matCost = 0;
  if (!job.matsIncluded) {
    if (job.manualCoatingsOverride && job.matVal !== undefined) {
      matCost = Math.round(Number(job.matVal) || 0);
    } else if (computedPaintGals > 0) {
      matCost = Math.round(computedPaintGals * perGalPrice);
    } else if (job.matVal && Number(job.matVal) > 0) {
      matCost = Math.round(Number(job.matVal));
    }
  }

  const sundriesCost = job.matsIncluded ? 0 : Math.round(parseFloat(String(job.sunVal)) || 0);
  const preTaxTotal = Math.round(finalLabor + repairLaborTotal + matCost + sundriesCost);
  const taxPct = Math.max(0, parseFloat(String(job.taxRate)) || 0);
  const taxAmount = taxPct > 0 ? Math.round(Math.max(0, preTaxTotal) * (taxPct / 100)) : 0;
  const grossTotal = Math.round(preTaxTotal + taxAmount);

  let totalPaid = 0;
  if (job.payments && job.payments.length > 0) {
    job.payments.forEach((p) => {
      totalPaid += Math.round(Number(p.amt) || 0);
    });
  } else if (job.depo > 0) {
    totalPaid = Math.round(job.depo);
  }
  const balanceDue = Math.max(0, grossTotal - totalPaid);

  const docTypeHeader =
    type === 'BILL' ? 'FINAL BILL' : type === 'MASTER RECORD' ? 'MASTER RECORD' : 'ESTIMATE';

  // 1. UNIFIED BLACK & YELLOW BRAND HEADER (#111111 + Transparent Circle Logo + Website URL)
  let y = await drawBrandedBlackHeader(doc, settings, {
    pageWidth,
    margin,
    docBadge: docTypeHeader,
    customLogoBase64,
  });

  // Helper to manage page breaks cleanly
  const checkPageBreak = (neededHeight: number) => {
    if (y + neededHeight > pageHeight - 50) {
      doc.addPage();
      y = 40;
    }
  };

  // Section Header with Gold Blotch (Authentic Krueger contractor style: #f1c40f)
  const drawSectionHeader = (title: string) => {
    checkPageBreak(30);
    // Gold blotch (crisp 4pt x 12pt rectangle)
    doc.setFillColor(241, 196, 15);
    doc.rect(margin, y - 10, 4, 12, 'F');

    // Section title text - clean integer 10pt bold
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(80, 80, 80);
    doc.text(title, margin + 10, y);
    y += 16;
  };


  // 3. METADATA SECTION: Customer Contact (Name, Address, Phone, Email) on Left; Date & Scheduled Date on Right
  checkPageBreak(72);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  doc.text('CUSTOMER:', margin, y);
  doc.text('DATE:', rightMargin, y, { align: 'right' });

  y += 14;
  const metaStartY = y;

  // Left Column: Customer Name, Address, Phone, Email
  let leftY = metaStartY;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(0, 0, 0);
  const custNameLines = doc.splitTextToSize(customer.name || 'Valued Client', 330);
  doc.text(custNameLines, margin, leftY);
  leftY += custNameLines.length * 13;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(50, 50, 50);
  if (customer.address && customer.address.trim()) {
    const addrLines = doc.splitTextToSize(customer.address.trim(), 330);
    doc.text(addrLines, margin, leftY);
    leftY += addrLines.length * 12.5;
  }
  if (customer.phone && customer.phone.trim()) {
    doc.text(customer.phone.trim(), margin, leftY);
    leftY += 12.5;
  }
  if (customer.email && customer.email.trim()) {
    const emailLines = doc.splitTextToSize(customer.email.trim(), 330);
    doc.text(emailLines, margin, leftY);
    leftY += emailLines.length * 12.5;
  }

  // Right Column: Document Date + Scheduled Job Date (when set)
  let rightY = metaStartY;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(50, 50, 50);
  doc.text(job.date || new Date().toLocaleDateString(), rightMargin, rightY, { align: 'right' });
  rightY += 15;

  const rawSchedDate = (job.schedDate || job.scheduledDate || job.startDate || '').trim();
  if (rawSchedDate) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(0, 0, 0);
    doc.text('SCHEDULED DATE:', rightMargin, rightY, { align: 'right' });
    rightY += 12;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(50, 50, 50);
    const schedLabel =
      job.schedEndDate && job.schedEndDate.trim() && job.schedEndDate.trim() !== rawSchedDate
        ? `${formatScheduledDate(rawSchedDate)} – ${formatScheduledDate(job.schedEndDate.trim())}`
        : formatScheduledDate(rawSchedDate);
    doc.text(schedLabel, rightMargin, rightY, { align: 'right' });
    rightY += 13;
  }

  y = Math.max(leftY, rightY) + 8;

  // 4. SECTION: PREP WORK (Only rendered when job-level prep notes are specified)
  const rawJobPrep = (job.prepScope || '').trim();
  if (rawJobPrep) {
    drawSectionHeader('PREP WORK');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(30, 30, 30);

    const prepRawLines = rawJobPrep.split('\n');
    const bulletIndent = 12;
    const lineHeight = 13.5;

    prepRawLines.forEach((rawLine) => {
      const t = rawLine.trim();
      if (!t) {
        y += 5;
        return;
      }

      const isBullet = /^[-•*]\s+/.test(t);
      if (isBullet) {
        const bodyText = t.replace(/^[-•*]\s+/, '');
        const wrapped = doc.splitTextToSize(bodyText, contentWidth - bulletIndent);
        checkPageBreak(wrapped.length * lineHeight + 4);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(9.5);
        doc.setTextColor(30, 30, 30);
        doc.text('•', margin + 2, y);
        wrapped.forEach((wLine: string, wIdx: number) => {
          doc.text(wLine, margin + bulletIndent, y + wIdx * lineHeight);
        });
        y += wrapped.length * lineHeight + 3;
      } else {
        const wrapped = doc.splitTextToSize(t, contentWidth);
        checkPageBreak(wrapped.length * lineHeight + 4);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(9.5);
        doc.setTextColor(30, 30, 30);
        wrapped.forEach((wLine: string, wIdx: number) => {
          doc.text(wLine, margin, y + wIdx * lineHeight);
        });
        y += wrapped.length * lineHeight + 3;
      }
    });

    y += 8;
  }

  // Reserved width for price column on the right (strictly prevents any text overlap)
  const priceColWidth = 85;
  const itemTextWidth = contentWidth - priceColWidth; // e.g. 532 - 85 = 447 pt

  // 5. SECTION: SCOPE OF WORK
  drawSectionHeader('SCOPE OF WORK: Apply two full coats of paint to all areas as follows');

  if (job.rooms && job.rooms.length > 0) {
    job.rooms.forEach((r) => {
      const roomName = (r.n || 'Area').trim();
      const roomPrice = Math.round(Number(r.r) || 0);
      const showLinePaint = r.sp !== false;

      const currentRoomGals = computeRoomExactGallons(r, spreadRate);
      const safeProd = cleanOptionalSpec(r.prod);
      const safeSheen = cleanOptionalSpec(r.sheen);
      const safeColor = cleanOptionalSpec(r.color);

      // Build clean paint details, strictly omitting blank/unselected product, sheen, or color
      let paintDetail = '';
      if (showLinePaint && (currentRoomGals > 0 || safeProd || safeSheen || safeColor)) {
        const paintParts: string[] = [];
        if (currentRoomGals > 0) {
          const galText = formatExactGallons(currentRoomGals);
          const coatSuffix = r.coats === 1 ? ' (1 Coat)' : '';
          paintParts.push(
            `Paint est.: ${galText} ${galText === '1' ? 'Gal' : 'Gals'}${coatSuffix}`
          );
        }
        if (safeProd) paintParts.push(safeProd);
        if (safeSheen) paintParts.push(`(${safeSheen})`);
        if (safeColor) paintParts.push(`Color: ${safeColor}`);
        paintDetail = paintParts.join(' - ');
      }

      // Room-specific prep & setup checklist items (expanded to client-ready estimate phrasing)
      const roomPrepList = Array.isArray(r.prep)
        ? r.prep.map((p) => resolvePrepOptionScopeText(p)).filter(Boolean)
        : [];
      const roomPrepDetail =
        roomPrepList.length > 0 ? `Prep & Setup: ${roomPrepList.join(' • ')}` : '';

      // Room name in crisp bold helvetica (no dash prefix!)
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      const nameLines = doc.splitTextToSize(roomName, itemTextWidth);

      // Paint lines in light gray tone
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      const paintLines = paintDetail
        ? doc.splitTextToSize(paintDetail, itemTextWidth - 10)
        : [];

      // Room prep lines in crisp charcoal tone
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      const roomPrepLines = roomPrepDetail
        ? doc.splitTextToSize(roomPrepDetail, itemTextWidth - 10)
        : [];

      const neededHeight =
        nameLines.length * 14 + paintLines.length * 12.5 + roomPrepLines.length * 12.5 + 14;
      checkPageBreak(neededHeight);

      const startY = y;

      // 1. Render Room Name (Bold black)
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.setTextColor(0, 0, 0);
      nameLines.forEach((lText: string, lIdx: number) => {
        doc.text(lText, margin, startY + lIdx * 14);
      });

      let detailY = startY + nameLines.length * 14;

      // 2. Render paint line underneath in light gray tone
      if (paintLines.length > 0) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.5);
        doc.setTextColor(125, 125, 125);
        paintLines.forEach((pText: string, pIdx: number) => {
          doc.text(pText, margin + 10, detailY + pIdx * 12.5);
        });
        detailY += paintLines.length * 12.5;
      }

      // 3. Render room prep & setup items underneath in crisp charcoal
      if (roomPrepLines.length > 0) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.5);
        doc.setTextColor(65, 65, 65);
        roomPrepLines.forEach((rpText: string, rpIdx: number) => {
          doc.text(rpText, margin + 10, detailY + rpIdx * 12.5);
        });
        detailY += roomPrepLines.length * 12.5;
      }

      // 4. Render Price on first line on Right (bold black)
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.setTextColor(0, 0, 0);
      doc.text(`$${roomPrice}`, rightMargin, startY, { align: 'right' });

      // Subtle dashed separator line below item
      const blockBottomY = detailY;
      doc.setDrawColor(235, 235, 235);
      doc.setLineDashPattern([2, 2], 0);
      doc.line(margin, blockBottomY + 2, rightMargin, blockBottomY + 2);
      doc.setLineDashPattern([], 0);

      y = blockBottomY + 9;
    });
  } else {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(10);
    doc.setTextColor(120, 120, 120);
    doc.text('Scope of work per client consultation.', margin, y);
    y += 18;
  }

  // General scope notes if present
  if (job.scope && job.scope.trim()) {
    checkPageBreak(25);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(30, 30, 30);
    const scopeLines = doc.splitTextToSize(job.scope.trim(), contentWidth);
    doc.text(scopeLines, margin, y + 2);
    y += scopeLines.length * 14 + 10;
  }

  // 6. SECTION: REPAIRS & HOURLY LABOR (distinct section separate from Painting Scope; omitted cleanly when 0 repairs)
  if (job.repairs && job.repairs.length > 0) {
    drawSectionHeader(
      repairsBreakdown.isAllFlat
        ? 'REPAIRS'
        : `REPAIRS & HOURLY LABOR  (@ $${repairRate}/hr)`
    );
    job.repairs.forEach((rep) => {
      const h = Math.max(0, parseFloat(String(rep.h)) || 0);
      const mats = Math.max(0, Math.round(parseFloat(String(rep.m)) || 0));
      const repCost = computeRepairLineTotal(rep, repairRate);
      const isFlat = isRepairFlatPriced(rep);
      const repDesc = (rep.d || 'Surface repair').trim();

      // Only show hours & hourly rate breakdown for repairs explicitly entered in Hourly Mode
      let repMeta = '';
      if (!isFlat) {
        const hrsText = `${formatRepairHours(h)} ${h === 1 ? 'hr' : 'hrs'}`;
        const detailParts: string[] = [`${hrsText} @ $${repairRate}/hr`];
        if (mats > 0) detailParts.push(`+$${mats} materials`);
        repMeta = detailParts.join('  •  ');
      }

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      const repLines = doc.splitTextToSize(repDesc, itemTextWidth);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      const metaLines = repMeta ? doc.splitTextToSize(repMeta, itemTextWidth - 10) : [];

      const neededHeight = repLines.length * 14 + metaLines.length * 12 + 12;
      checkPageBreak(neededHeight);

      const startY = y;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.setTextColor(0, 0, 0);
      repLines.forEach((lText: string, lIdx: number) => {
        doc.text(lText, margin, startY + lIdx * 14);
      });

      const metaStartY = startY + repLines.length * 14;
      if (metaLines.length > 0) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.5);
        doc.setTextColor(105, 105, 105);
        metaLines.forEach((mText: string, mIdx: number) => {
          doc.text(mText, margin + 10, metaStartY + mIdx * 12);
        });
      }

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.setTextColor(0, 0, 0);
      doc.text(`$${repCost}`, rightMargin, startY, { align: 'right' });

      const blockBottomY = metaStartY + metaLines.length * 12;
      doc.setDrawColor(235, 235, 235);
      doc.setLineDashPattern([2, 2], 0);
      doc.line(margin, blockBottomY + 2, rightMargin, blockBottomY + 2);
      doc.setLineDashPattern([], 0);

      y = blockBottomY + 8;
    });
    y += 4;
  }

  // 7. SECTION: ITEMIZATION
  drawSectionHeader('ITEMIZATION');
  checkPageBreak(80);

  const drawItemizationRow = (label: string, value: string, isColorRed = false) => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    const labelLines = doc.splitTextToSize(label, itemTextWidth);

    const neededHeight = labelLines.length * 14 + 6;
    checkPageBreak(neededHeight);

    const startY = y;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(30, 30, 30);
    labelLines.forEach((lText: string, lIdx: number) => {
      doc.text(lText, margin, startY + lIdx * 14);
    });

    doc.setFont('helvetica', 'bold');
    if (isColorRed) {
      doc.setTextColor(192, 57, 43); // Red
    } else {
      doc.setTextColor(0, 0, 0);
    }
    doc.text(value, rightMargin, startY, { align: 'right' });

    const blockBottomY = startY + labelLines.length * 14;
    doc.setDrawColor(235, 235, 235);
    doc.line(margin, blockBottomY + 2, rightMargin, blockBottomY + 2);
    y = blockBottomY + 6;
  };

  // Labor line
  if (type === 'BILL' || job.showLaborTotal) {
    drawItemizationRow('Labor & Prep', `$${laborOnly}`);
  } else {
    drawItemizationRow('Labor & Prep', '');
  }

  // Discount
  if (dAmt > 0) {
    const descStr = dType === 'PCT' ? `${dLabel} (${dVal}%)` : dLabel;
    drawItemizationRow(descStr, `-$${dAmt}`, true);
  }

  // Repairs total (distinct from Painting Scope & Coatings)
  if (job.repairs && job.repairs.length > 0) {
    const repairItemLabel = repairsBreakdown.isAllFlat
      ? `Repairs (${repairsItemMeta})`
      : `Repairs & Hourly Labor (${repairsItemMeta})`;
    drawItemizationRow(repairItemLabel, `$${repairLaborTotal}`);
  }

  // Coatings & Sundries (Always billed in rounded-up whole gallons)
  const fullGalUnit = computedPaintGals === 1 ? 'Full Gallon' : 'Full Gallons';
  if (job.matsIncluded) {
    drawItemizationRow(
      `Coatings & Materials ${computedPaintGals > 0 ? `(${computedPaintGals} ${fullGalUnit} Est.)` : ''}`,
      'INCLUDED'
    );
  } else {
    drawItemizationRow(
      `Coatings (${computedPaintGals} ${fullGalUnit} @ $${perGalPrice}/gal)`,
      `$${matCost}`
    );
    if (sundriesCost > 0) {
      drawItemizationRow('Other Materials and Sundries', `$${sundriesCost}`);
    }
  }

  // Optional Sales Tax
  if (taxAmount > 0) {
    drawItemizationRow(`Sales Tax (${taxPct}%)`, `$${taxAmount}`);
  }

  // Bill Gross and payments
  if (type === 'BILL') {
    y += 4;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(35, 23, 9);
    doc.text('Gross Total', margin, y);
    doc.text(`$${grossTotal}`, rightMargin, y, { align: 'right' });
    y += 18;

    if (job.payments && job.payments.length > 0) {
      job.payments.forEach((p) => {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(10);
        doc.setTextColor(100, 100, 100);
        doc.text(`Payment (${p.date}):`, margin, y);
        doc.text(`-$${Math.round(Number(p.amt) || 0)}`, rightMargin, y, { align: 'right' });
        y += 15;
      });
    }

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(0, 0, 0);
    doc.text(`TOTAL PAID: -$${totalPaid}`, rightMargin, y, { align: 'right' });
    y += 18;
  }

  // 8. FINAL TOTAL BANNER (Gold #f1c40f with dark border #3b2b1d)
  checkPageBreak(64);
  y += 6;
  const isBill = type === 'BILL';
  const labelTitle = isBill ? 'TOTAL BALANCE DUE:' : 'ESTIMATED TOTAL:';
  const labelVal = isBill ? `$${balanceDue}` : `$${grossTotal}`;

  doc.setFillColor(241, 196, 15); // #f1c40f
  doc.rect(margin, y, contentWidth, 26, 'F');
  doc.setDrawColor(59, 43, 29); // #3b2b1d
  doc.setLineWidth(1.5);
  doc.rect(margin, y, contentWidth, 26, 'S');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(0, 0, 0);
  doc.text(`${labelTitle} ${labelVal}`, rightMargin - 12, y + 18, { align: 'right' });
  y += 32;

  // 50% Day-One Deposit callout on Estimate PDFs (includes Rooms, Repairs, Materials & Tax)
  if (!isBill && grossTotal > 0) {
    const fiftyPercentDeposit = Math.round(grossTotal * 0.5);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(70, 55, 30);
    doc.text(
      `50% Day-One Deposit Due at Start: $${fiftyPercentDeposit}   •   Remaining Balance Upon Completion: $${Math.max(
        0,
        grossTotal - fiftyPercentDeposit
      )}`,
      rightMargin,
      y + 4,
      { align: 'right' }
    );
    y += 14;
  } else {
    y += 6;
  }

  // 9. CLIENT AUTHORIZATION & SIGNATURE BLOCK
  checkPageBreak(120);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(50, 50, 50);
  doc.text(
    'By signing below or authorizing electronically, the client accepts the itemized scope of work, pricing, and terms outlined in this document.',
    margin,
    y
  );
  y += 12;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  doc.text('CLIENT AUTHORIZATION & SIGNATURE:', margin, y);
  y += 6;

  if (job.clientSig && job.clientSig.length > 50) {
    try {
      doc.addImage(job.clientSig, 'PNG', margin, y, 160, 44);
      y += 48;
    } catch {
      doc.setDrawColor(170, 170, 170);
      doc.rect(margin, y, 220, 44, 'S');
      y += 48;
    }
  } else {
    // Blank signature box
    doc.setDrawColor(170, 170, 170);
    doc.setLineWidth(1);
    doc.rect(margin, y, 220, 44, 'S');
    y += 50;

    // Remote approval dashed box
    doc.setDrawColor(200, 200, 200);
    doc.setLineDashPattern([3, 3], 0);
    doc.rect(margin, y, contentWidth, 34, 'S');
    doc.setLineDashPattern([], 0);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(50, 50, 50);
    doc.text('REMOTE APPROVAL INSTRUCTIONS:', margin + 8, y + 11);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(80, 80, 80);
    doc.text(
      'To approve this estimate electronically, please reply to the email or text message containing this document stating:',
      margin + 8,
      y + 20
    );

    doc.setFont('helvetica', 'italic');
    doc.setTextColor(30, 30, 30);
    doc.text(
      `"I, ${customer.name}, accept this estimate and authorize Krueger Painting to proceed."`,
      margin + 8,
      y + 28
    );
    y += 42;
  }

  // 10. TWO-COLUMN LEGAL & WARRANTY POLICIES + SUBTLE ESTIMATE FOOTER CARD
  const colWidth = (contentWidth - 16) / 2;
  const col1X = margin;
  const col2X = margin + colWidth + 16;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);
  const t1Lines = doc.splitTextToSize(
    settings.t1 ||
      'Krueger Painting uses high-quality coatings and prep work for lasting finishes. Standard projects include full two-coat application.',
    colWidth
  );
  const t2Lines = doc.splitTextToSize(
    (job.paymentTerms && job.paymentTerms.trim()) ||
      settings.t2 ||
      'A 50% deposit is requested on the first day to initiate work. The remaining balance is due upon physical completion.',
    colWidth
  );
  const t3Lines = doc.splitTextToSize(
    settings.t3 ||
      'Final color selections must be provided by the homeowner before the start date. Assistance available upon request.',
    colWidth
  );
  const t4Lines = doc.splitTextToSize(
    settings.t4 ||
      'Warranty excludes damage caused by structural settling or moisture issues. Unforeseen issues will be discussed immediately.',
    colWidth
  );

  const row1Height = Math.max(t1Lines.length, t2Lines.length) * 8 + 12;
  const row2Height = Math.max(t3Lines.length, t4Lines.length) * 8 + 10;
  const legalBlockHeight = 10 + row1Height + row2Height;
  const includeEstimateFooterCard = type === 'ESTIMATE';
  const reservedFooterHeight = includeEstimateFooterCard ? 66 : 16;

  // Keep legal policies and subtle estimate footer card together on the final page (never create an orphan card page)
  if (y + legalBlockHeight + reservedFooterHeight > pageHeight - 14) {
    doc.addPage();
    y = 40;
  }

  doc.setDrawColor(210, 210, 210);
  doc.setLineWidth(1);
  doc.line(margin, y, rightMargin, y);
  y += 10;

  // Row 1: Term 1 & 2
  const row1Y = y;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7);
  doc.setTextColor(0, 0, 0);
  doc.text('1. QUALITY & MATERIAL STANDARDS:', col1X, row1Y);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(70, 70, 70);
  doc.text(t1Lines, col1X, row1Y + 8);

  doc.setFont('helvetica', 'bold');
  doc.setTextColor(0, 0, 0);
  doc.text('2. PAYMENT POLICY:', col2X, row1Y);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(70, 70, 70);
  doc.text(t2Lines, col2X, row1Y + 8);

  // Row 2: Term 3 & 4
  const row2Y = row1Y + row1Height;
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(0, 0, 0);
  doc.text('3. COLOR SELECTION POLICY:', col1X, row2Y);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(70, 70, 70);
  doc.text(t3Lines, col1X, row2Y + 8);

  doc.setFont('helvetica', 'bold');
  doc.setTextColor(0, 0, 0);
  doc.text('4. EXCLUSIONS & WARRANTY TERMS:', col2X, row2Y);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(70, 70, 70);
  doc.text(t4Lines, col2X, row2Y + 8);

  // 11. SUBTLE EMBEDDED HORIZONTAL BUSINESS CARD FOOTER STRIP (Estimate PDFs Only — Existing Final Page)
  if (includeEstimateFooterCard) {
    const afterLegalY = row2Y + row2Height;
    const cardHeight = 52;
    const bottomPadding = 18;
    const pinnedBottomY = pageHeight - bottomPadding - cardHeight;
    // Pin cleanly at the very bottom footer of the existing final page, or sit directly below legal text if tight
    const cardY = Math.min(Math.max(afterLegalY + 8, pinnedBottomY), pageHeight - cardHeight - 10);

    // Dark sleek horizontal strip (#111111) with gold accent stripe (#f1c40f)
    doc.setFillColor(17, 17, 17);
    doc.roundedRect(margin, cardY, contentWidth, cardHeight, 4, 4, 'F');

    // Subtle gold left bar & hairline top accent
    doc.setFillColor(241, 196, 15);
    doc.rect(margin, cardY, 4, cardHeight, 'F');
    doc.setDrawColor(241, 196, 15);
    doc.setLineWidth(0.9);
    doc.line(margin + 4, cardY + 0.5, rightMargin - 2, cardY + 0.5);

    const textLeftX = margin + 14;
    const biz = KRUEGER_BUSINESS_CARD;

    // Row 1: Company Name + Owner
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(241, 196, 15);
    const companyText = biz.company.toUpperCase();
    doc.text(companyText, textLeftX, cardY + 16);

    const companyWidth = doc.getTextWidth(companyText);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(120, 120, 128);
    doc.text('|', textLeftX + companyWidth + 6, cardY + 16);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(255, 255, 255);
    doc.text(biz.owner, textLeftX + companyWidth + 14, cardY + 16);

    // Row 2: Phone • Email • Website
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    doc.setTextColor(240, 244, 248);
    doc.text(
      `${biz.phoneDisplay}   •   ${biz.email}   •   ${biz.websiteDisplay}`,
      textLeftX,
      cardY + 30
    );

    // Row 3: Mailing Address
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(186, 194, 204);
    doc.text(biz.addressLine, textLeftX, cardY + 42);

    // Right Side: Crisp Vector QR Code linking to https://kruegerpaintingwi.com
    const qrBoxSize = 40;
    const qrBoxX = rightMargin - qrBoxSize - 6;
    const qrBoxY = cardY + (cardHeight - qrBoxSize) / 2;

    doc.setFillColor(255, 255, 255);
    doc.roundedRect(qrBoxX, qrBoxY, qrBoxSize, qrBoxSize, 2.5, 2.5, 'F');

    const qr = getQrMatrix(biz.websiteUrl);
    const quietPad = 3;
    const qrDrawSize = qrBoxSize - quietPad * 2;
    const cell = qrDrawSize / qr.size;

    doc.setFillColor(17, 17, 17);
    for (let r = 0; r < qr.size; r++) {
      for (let cIdx = 0; cIdx < qr.size; cIdx++) {
        if (qr.isDark(r, cIdx)) {
          doc.rect(qrBoxX + quietPad + cIdx * cell, qrBoxY + quietPad + r * cell, cell + 0.08, cell + 0.08, 'F');
        }
      }
    }

    // Make QR clickable in digital PDF viewers
    doc.link(qrBoxX, qrBoxY, qrBoxSize, qrBoxSize, { url: biz.websiteUrl });

    // Subtle right-aligned scan caption beside the QR code
    const captionRightX = qrBoxX - 7;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.8);
    doc.setTextColor(241, 196, 15);
    doc.text('Scan to visit website', captionRightX, cardY + 23, { align: 'right' });

    doc.setFont('helvetica', 'italic');
    doc.setFontSize(6.5);
    doc.setTextColor(203, 213, 225);
    doc.text('or save contact', captionRightX, cardY + 33, { align: 'right' });
  }

  // Output vector PDF
  const blob = doc.output('blob');
  const blobUrl = URL.createObjectURL(blob);
  const dataUrl = doc.output('dataurlstring');

  const cleanCustName =
    (customer.name || 'Client')
      .trim()
      .replace(/[^a-zA-Z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'Client';

  const formatFileDate = (rawDate?: string): string => {
    if (rawDate && /^\d{4}-\d{2}-\d{2}$/.test(rawDate.trim())) {
      return rawDate.trim();
    }
    if (rawDate) {
      const parsed = new Date(rawDate);
      if (!Number.isNaN(parsed.getTime())) {
        const y = parsed.getFullYear();
        const m = String(parsed.getMonth() + 1).padStart(2, '0');
        const d = String(parsed.getDate()).padStart(2, '0');
        return `${y}-${m}-${d}`;
      }
    }
    return getLocalTodayIso();
  };

  const docDateSlug = formatFileDate(
    type === 'BILL' ? getLocalTodayIso() : job.date
  );
  const docTypeSlug =
    type === 'BILL'
      ? 'Final-Bill'
      : type === 'MASTER RECORD'
      ? 'Master-Record'
      : 'Estimate';
  const fileName = `Krueger-Painting-${docTypeSlug}-${cleanCustName}-${docDateSlug}.pdf`;

  return {
    doc,
    blob,
    blobUrl,
    dataUrl,
    fileName,
    grossTotal,
    balanceDue,
  };
}

export function downloadPdfFile(result: GeneratedPdfResult) {
  const link = document.createElement('a');
  link.href = result.blobUrl;
  link.download = result.fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

/**
 * Opens a generated PDF directly in a full-screen browser tab/window in one tap.
 * Pass an optional preOpenedWindow (opened synchronously on click before async generation)
 * to bypass mobile/desktop popup blockers cleanly.
 */
export function openPdfDirectly(result: GeneratedPdfResult, preOpenedWindow?: Window | null): boolean {
  try {
    if (preOpenedWindow && !preOpenedWindow.closed) {
      preOpenedWindow.location.href = result.blobUrl;
      return true;
    }
    const win = window.open(result.blobUrl, '_blank', 'noopener,noreferrer');
    if (win) return true;
    const link = document.createElement('a');
    link.href = result.blobUrl;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    return true;
  } catch {
    downloadPdfFile(result);
    return false;
  }
}

export async function sharePdfFile(result: GeneratedPdfResult, title: string, text: string) {
  const pdfFile = new File([result.blob], result.fileName, { type: 'application/pdf' });

  if (navigator.canShare && navigator.canShare({ files: [pdfFile] })) {
    try {
      await navigator.share({
        title,
        text,
        files: [pdfFile],
      });
      return true;
    } catch {
      return false;
    }
  } else if (navigator.share) {
    try {
      await navigator.share({ title, text });
      downloadPdfFile(result);
      return true;
    } catch {
      return false;
    }
  } else {
    downloadPdfFile(result);
    return true;
  }
}

/**
 * Reconstructs a GeneratedPdfResult from a stored base64 data URL for instant viewing
 */
export function dataUrlToPdfResult(
  dataUrl: string,
  fileName: string,
  grossTotal = 0,
  balanceDue = 0
): GeneratedPdfResult {
  let blob: Blob;
  try {
    const base64Data = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
    const byteCharacters = atob(base64Data);
    const byteNumbers = new Array(byteCharacters.length);
    for (let i = 0; i < byteCharacters.length; i++) {
      byteNumbers[i] = byteCharacters.charCodeAt(i);
    }
    const byteArray = new Uint8Array(byteNumbers);
    blob = new Blob([byteArray], { type: 'application/pdf' });
  } catch {
    blob = new Blob([], { type: 'application/pdf' });
  }
  const blobUrl = URL.createObjectURL(blob);
  return {
    doc: null as any,
    blob,
    blobUrl,
    dataUrl,
    fileName,
    grossTotal,
    balanceDue,
  };
}

export interface LetterheadOptions {
  documentTitle?: string;
  dateStr?: string;
  recipientName?: string;
  recipientInfo?: string;
  bodyText?: string;
  showBlankLines?: boolean;
  includeSignatureLine?: boolean;
}

/**
 * Generates an official Krueger Painting Blank / Custom Business Letterhead PDF
 * featuring #111111 black-and-yellow styling, transparent circular logo, and
 * contact info ((262) 443-1199 / krueptg@gmail.com / kruegerpaintingwi.com).
 */
export async function generateBlankLetterheadPdf(
  options: LetterheadOptions,
  settings: PrintSettings,
  customLogoBase64?: string
): Promise<GeneratedPdfResult> {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'pt',
    format: 'letter', // 612 x 792 pt
  });

  const pageWidth = 612;
  const pageHeight = 792;
  const margin = 44;
  const contentWidth = pageWidth - margin * 2;
  const rightMargin = pageWidth - margin;

  // Extract clean street/city address from settings.hdr (strip trailing phone if present)
  const rawAddr = (settings.hdr || 'N630 Moraine Dr., Campbellsport, WI 53010').split('|')[0].trim();
  const streetAddress = rawAddr || 'N630 Moraine Dr., Campbellsport, WI 53010';

  const drawFooter = (pageNum: number, totalPages: number) => {
    const footerHeight = 34;
    const footerTop = pageHeight - footerHeight;

    // Gold accent stripe above footer
    doc.setFillColor(241, 196, 15); // #f1c40f
    doc.rect(0, footerTop - 3, pageWidth, 3, 'F');

    // Signature #111111 black footer band
    doc.setFillColor(17, 17, 17); // #111111
    doc.rect(0, footerTop, pageWidth, footerHeight, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(241, 196, 15);
    doc.text('KRUEGER PAINTING', margin, footerTop + 14);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    doc.setTextColor(225, 225, 225);
    doc.text(
      `${KRUEGER_PHONE}  •  ${KRUEGER_EMAIL}  •  ${KRUEGER_WEBSITE}  •  ${streetAddress}`,
      margin,
      footerTop + 26
    );

    if (totalPages > 1) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(241, 196, 15);
      doc.text(`Page ${pageNum} of ${totalPages}`, rightMargin, footerTop + 15, { align: 'right' });
    }
  };

  // --- PAGE 1 UNIFIED #111111 BLACK & YELLOW EXECUTIVE HEADER ---
  let y = await drawBrandedBlackHeader(doc, settings, {
    pageWidth,
    margin,
    customLogoBase64,
  });
  y += 6;

  const docTitle = (options.documentTitle || '').trim();
  const dateDisplay = (options.dateStr || '').trim();

  // Document Title & Date Row
  if (docTitle || dateDisplay) {
    if (docTitle) {
      // Signature gold accent bar beside document title
      doc.setFillColor(241, 196, 15);
      doc.rect(margin, y - 13, 5, 17, 'F');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(14);
      doc.setTextColor(18, 19, 24);
      const titleLines = doc.splitTextToSize(docTitle.toUpperCase(), contentWidth - 130);
      doc.text(titleLines, margin + 12, y);

      if (dateDisplay) {
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9.5);
        doc.setTextColor(80, 80, 80);
        doc.text(dateDisplay, rightMargin, y, { align: 'right' });
      }
      y += Math.max(titleLines.length * 16, 18) + 8;
    } else if (dateDisplay) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.setTextColor(70, 70, 70);
      doc.text(dateDisplay, rightMargin, y, { align: 'right' });
      y += 20;
    }

    // Subtle divider under title/date
    doc.setDrawColor(230, 230, 230);
    doc.setLineWidth(1);
    doc.line(margin, y - 4, rightMargin, y - 4);
    y += 14;
  }

  // Optional Recipient Block
  const recipName = (options.recipientName || '').trim();
  const recipInfo = (options.recipientInfo || '').trim();
  if (recipName || recipInfo) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(120, 95, 15);
    doc.text('TO:', margin, y);
    y += 14;

    if (recipName) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11);
      doc.setTextColor(18, 19, 24);
      const rNameLines = doc.splitTextToSize(recipName, contentWidth);
      doc.text(rNameLines, margin, y);
      y += rNameLines.length * 14;
    }

    if (recipInfo) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(10);
      doc.setTextColor(55, 55, 55);
      const rInfoLines = doc.splitTextToSize(recipInfo, contentWidth);
      doc.text(rInfoLines, margin, y);
      y += rInfoLines.length * 13.5;
    }
    y += 14;
  }

  const bottomLimit = pageHeight - (options.includeSignatureLine ? 120 : 62);
  const bodyContent = (options.bodyText || '').trim();

  if (bodyContent) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10.5);
    doc.setTextColor(25, 25, 25);

    const paragraphs = options.bodyText!.split('\n');
    const lineHeight = 15.5;

    paragraphs.forEach((para) => {
      if (!para.trim()) {
        y += 10;
        if (y > pageHeight - 62) {
          doc.addPage();
          // Mini continuation header bar
          doc.setFillColor(18, 19, 24);
          doc.rect(0, 0, pageWidth, 24, 'F');
          doc.setFillColor(241, 196, 15);
          doc.rect(0, 24, pageWidth, 3, 'F');
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(8.5);
          doc.setTextColor(241, 196, 15);
          doc.text('KRUEGER PAINTING', margin, 15);
          doc.setFont('helvetica', 'normal');
          doc.setTextColor(220, 220, 220);
          doc.text(docTitle || 'Official Correspondence', rightMargin, 15, { align: 'right' });
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(10.5);
          doc.setTextColor(25, 25, 25);
          y = 54;
        }
        return;
      }

      const wrappedLines: string[] = doc.splitTextToSize(para, contentWidth);
      wrappedLines.forEach((line) => {
        if (y + lineHeight > pageHeight - 62) {
          doc.addPage();
          doc.setFillColor(18, 19, 24);
          doc.rect(0, 0, pageWidth, 24, 'F');
          doc.setFillColor(241, 196, 15);
          doc.rect(0, 24, pageWidth, 3, 'F');
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(8.5);
          doc.setTextColor(241, 196, 15);
          doc.text('KRUEGER PAINTING', margin, 15);
          doc.setFont('helvetica', 'normal');
          doc.setTextColor(220, 220, 220);
          doc.text(docTitle || 'Official Correspondence', rightMargin, 15, { align: 'right' });
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(10.5);
          doc.setTextColor(25, 25, 25);
          y = 54;
        }
        doc.text(line, margin, y);
        y += lineHeight;
      });
    });
  } else if (options.showBlankLines) {
    // Draw subtle light writing lines for handwritten field notes
    doc.setDrawColor(225, 225, 225);
    doc.setLineWidth(0.75);
    let lineY = y + 12;
    while (lineY < bottomLimit) {
      doc.line(margin, lineY, rightMargin, lineY);
      lineY += 26;
    }
  }

  // Optional Signature Block near bottom of last page
  if (options.includeSignatureLine) {
    if (y > pageHeight - 115) {
      doc.addPage();
      y = 60;
    }
    const sigY = Math.max(y + 36, pageHeight - 102);
    doc.setDrawColor(60, 60, 60);
    doc.setLineWidth(1);
    doc.line(margin, sigY, margin + 230, sigY);
    doc.line(rightMargin - 140, sigY, rightMargin, sigY);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(60, 60, 60);
    doc.text('KRUEGER PAINTING  •  SIGNATURE', margin, sigY + 13);
    doc.text('DATE', rightMargin - 140, sigY + 13);
  }

  // Apply black-and-yellow branded footer on every page
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    drawFooter(p, totalPages);
  }

  const blob = doc.output('blob');
  const blobUrl = URL.createObjectURL(blob);
  const dataUrl = doc.output('dataurlstring');

  const safeTitle = docTitle
    ? docTitle.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '')
    : 'Blank_Letterhead';
  const fileName = `Krueger_Painting_${safeTitle}.pdf`;

  return {
    doc,
    blob,
    blobUrl,
    dataUrl,
    fileName,
    grossTotal: 0,
    balanceDue: 0,
  };
}

/**
 * Truncates text cleanly to fit inside a given width (pt) in jsPDF.
 */
function truncateToWidth(doc: jsPDF, text: string, maxWidth: number): string {
  const cleaned = String(text || '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return '';
  if (doc.getTextWidth(cleaned) <= maxWidth) return cleaned;
  let cut = cleaned;
  while (cut.length > 1 && doc.getTextWidth(`${cut}…`) > maxWidth) {
    cut = cut.slice(0, -1);
  }
  return `${cut.trimEnd()}…`;
}

/**
 * Generates a strictly 1-Page Master Customer Record Dossier PDF:
 * `Krueger-Painting-Customer-Record-[ClientName].pdf`
 *
 * Includes:
 * 1. Branded Krueger Painting Header + Client Contact Info, Status & Site Notes
 * 2. 4-Card Financial Totals Strip across all projects (Estimated, Final Billed, Payments, Balance Due)
 * 3. All Projects Summary Table (Project | Dates | Status | Rooms/Scope | Estimate $ | Final Bill $)
 * 4. Saved Paint & Color Spec Log (rooms, products, colors, sheens — strictly omitting blank fields)
 */
export async function generateCustomerRecordPdf(
  customer: Customer,
  settings: PrintSettings,
  constants: SystemConstants,
  customLogoBase64?: string
): Promise<GeneratedPdfResult> {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'pt',
    format: 'letter', // 612 x 792 pt — strictly 1 page
  });

  const pageWidth = 612;
  const pageHeight = 792;
  const margin = 36;
  const contentWidth = pageWidth - margin * 2; // 540 pt
  const rightMargin = pageWidth - margin;

  // 1. Official Krueger Painting Black & Yellow Brand Header
  let y = await drawBrandedBlackHeader(doc, settings, {
    pageWidth,
    margin,
    docBadge: 'CUSTOMER RECORD',
    customLogoBase64,
  });

  const jobs = customer.jobs || [];
  const custStage = getCustomerPipelineStage(customer);
  const custStageMeta = PIPELINE_STAGE_META[custStage];

  // Helper: Gold blotch compact section header
  const drawCompactSectionHeader = (title: string) => {
    doc.setFillColor(241, 196, 15);
    doc.rect(margin, y - 8.5, 3.5, 10, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(35, 35, 40);
    doc.text(title, margin + 8.5, y);
    y += 11;
  };

  // =========================================================================
  // SECTION 1: CLIENT PROFILE & SITE NOTES
  // =========================================================================
  const profileTopY = y;
  const leftColW = 282;
  const rightColX = margin + leftColW + 12;
  const rightColW = contentWidth - leftColW - 12; // 246 pt

  // Left: Name + Status Pill + Contact Lines
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13.5);
  doc.setTextColor(17, 17, 17);
  const displayName = truncateToWidth(doc, customer.name || 'Valued Client', leftColW - 88);
  const nameTextW = doc.getTextWidth(displayName);
  doc.text(displayName, margin, profileTopY + 2);

  // Status badge right beside name (zero overlap)
  const statusBadgeText = custStageMeta.label.toUpperCase();
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.8);
  const badgeW = Math.min(84, doc.getTextWidth(statusBadgeText) + 12);
  const badgeX = margin + Math.min(nameTextW + 8, leftColW - badgeW);
  doc.setFillColor(241, 196, 15);
  doc.roundedRect(badgeX, profileTopY - 8.5, badgeW, 13, 2.5, 2.5, 'F');
  doc.setTextColor(17, 17, 17);
  doc.text(statusBadgeText, badgeX + badgeW / 2, profileTopY + 0.5, { align: 'center' });

  let leftY = profileTopY + 15;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(55, 65, 81);

  if (customer.address?.trim()) {
    const addrText = truncateToWidth(doc, customer.address.trim(), leftColW);
    doc.text(addrText, margin, leftY);
    leftY += 11.5;
  }

  const contactBits = [customer.phone?.trim(), customer.email?.trim()].filter(Boolean);
  if (contactBits.length > 0) {
    doc.text(truncateToWidth(doc, contactBits.join('   •   '), leftColW), margin, leftY);
    leftY += 11.5;
  }

  doc.setFontSize(7.4);
  doc.setTextColor(100, 116, 139);
  doc.text(
    `${jobs.length} project${jobs.length === 1 ? '' : 's'} on file   •   Record Date: ${getLocalTodayIso()}`,
    margin,
    leftY
  );
  leftY += 8;

  // Right: Site & Customer Notes Box
  const rawNotes = (customer.notes || '').trim();
  const noteBoxH = 52;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.75);
  doc.roundedRect(rightColX, profileTopY - 10, rightColW, noteBoxH, 3, 3, 'FD');

  doc.setFillColor(241, 196, 15);
  doc.rect(rightColX, profileTopY - 10, 3, noteBoxH, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.8);
  doc.setTextColor(71, 85, 105);
  doc.text('SITE & CUSTOMER NOTES', rightColX + 8, profileTopY);

  doc.setFont('helvetica', rawNotes ? 'normal' : 'italic');
  doc.setFontSize(7.6);
  doc.setTextColor(rawNotes ? 30 : 120, rawNotes ? 41 : 130, rawNotes ? 59 : 145);
  const noteLines: string[] = doc.splitTextToSize(
    rawNotes || 'No site notes, gate codes, or special requests logged.',
    rightColW - 14
  );
  const clippedNotes = noteLines.slice(0, 3);
  if (noteLines.length > 3) {
    clippedNotes[2] = truncateToWidth(doc, `${clippedNotes[2]}…`, rightColW - 14);
  }
  clippedNotes.forEach((line, i) => {
    doc.text(line, rightColX + 8, profileTopY + 11 + i * 9.5);
  });

  y = Math.max(leftY, profileTopY - 10 + noteBoxH) + 12;

  // =========================================================================
  // SECTION 2: FINANCIAL TOTALS STRIP (ACROSS ALL PROJECTS)
  // =========================================================================
  let totalEstimated = 0;
  let totalFinalBilled = 0;
  let billedProjectCount = 0;
  let totalPaymentsReceived = 0;
  let totalBalanceDue = 0;

  const projectRows = jobs.map((j, idx) => {
    const estSnap = getEstimateSnapshot(j);
    const estTot = computeSnapshotTotals(estSnap, constants);
    const billSnap = getFinalBillSnapshot(j);
    const billTot = billSnap ? computeSnapshotTotals(billSnap, constants) : null;

    totalEstimated += estTot.grossTotal;
    if (billTot) {
      totalFinalBilled += billTot.grossTotal;
      billedProjectCount += 1;
    }

    const activeTot = billTot || estTot;
    totalPaymentsReceived += activeTot.totalPaid;
    totalBalanceDue += activeTot.balanceDue;

    const isDraft = j.status === 'DRAFT';
    const stage = normalizePipelineStage(j.status);
    const statusLabel = isDraft ? 'Draft' : PIPELINE_STAGE_META[stage].shortLabel;

    const dateText = j.schedDate
      ? formatScheduledDate(j.schedDate).replace(/^[A-Za-z]+,\s*/, '')
      : j.date || 'Unscheduled';

    const activeSnap = billSnap || estSnap;
    const roomNames = (activeSnap.rooms || [])
      .map((r) => (r.n || '').trim())
      .filter(Boolean);
    const scopeSummary =
      roomNames.length > 0
        ? roomNames.join(', ')
        : (activeSnap.scope || '').trim() || 'General painting scope';

    return {
      title: (j.title || `Project #${idx + 1}`).trim(),
      dateText,
      statusLabel,
      scopeSummary,
      estGross: estTot.grossTotal,
      billGross: billTot ? billTot.grossTotal : null,
      activeSnap,
    };
  });

  const cardGap = 8;
  const kpiW = (contentWidth - cardGap * 3) / 4;
  const kpiH = 44;
  const kpiCards: Array<{
    label: string;
    value: string;
    sub: string;
    accent: [number, number, number];
  }> = [
    {
      label: 'TOTAL ESTIMATED',
      value: `$${totalEstimated.toLocaleString()}`,
      sub: `${jobs.length} project${jobs.length === 1 ? '' : 's'}`,
      accent: [241, 196, 15],
    },
    {
      label: 'TOTAL FINAL BILLED',
      value: `$${totalFinalBilled.toLocaleString()}`,
      sub: `${billedProjectCount} final bill${billedProjectCount === 1 ? '' : 's'}`,
      accent: [22, 163, 74],
    },
    {
      label: 'PAYMENTS RECEIVED',
      value: `$${totalPaymentsReceived.toLocaleString()}`,
      sub: 'deposits & payments',
      accent: [2, 132, 199],
    },
    {
      label: 'BALANCE DUE',
      value: `$${totalBalanceDue.toLocaleString()}`,
      sub: totalBalanceDue > 0 ? 'remaining balance' : 'paid / settled',
      accent: totalBalanceDue > 0 ? [220, 38, 38] : [22, 163, 74],
    },
  ];

  kpiCards.forEach((card, i) => {
    const cx = margin + i * (kpiW + cardGap);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(218, 224, 232);
    doc.setLineWidth(0.75);
    doc.roundedRect(cx, y, kpiW, kpiH, 3, 3, 'FD');

    doc.setFillColor(card.accent[0], card.accent[1], card.accent[2]);
    doc.rect(cx, y, kpiW, 3, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.4);
    doc.setTextColor(100, 116, 139);
    doc.text(card.label, cx + 7, y + 12.5);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.setTextColor(17, 17, 17);
    doc.text(card.value, cx + 7, y + 28.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.6);
    doc.setTextColor(100, 116, 139);
    doc.text(card.sub, cx + 7, y + 38.5);
  });

  y += kpiH + 16;

  // =========================================================================
  // SECTION 3: ALL PROJECTS SUMMARY TABLE
  // =========================================================================
  drawCompactSectionHeader(`ALL PROJECTS SUMMARY (${projectRows.length})`);

  // Column layout totaling 540 pt
  const colNameX = margin + 5;
  const colDateX = margin + 125;
  const colStatX = margin + 198;
  const colScopeX = margin + 258;
  const colEstRightX = margin + 474;
  const colBillRightX = rightMargin - 5;

  // Header bar
  const tableHeaderH = 16;
  doc.setFillColor(17, 17, 17);
  doc.rect(margin, y, contentWidth, tableHeaderH, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.2);
  doc.setTextColor(241, 196, 15);
  const hdrTextY = y + 10.8;
  doc.text('PROJECT NAME', colNameX, hdrTextY);
  doc.text('DATES', colDateX, hdrTextY);
  doc.text('STATUS', colStatX, hdrTextY);
  doc.text('ROOMS / SCOPE SUMMARY', colScopeX, hdrTextY);
  doc.text('ESTIMATE', colEstRightX, hdrTextY, { align: 'right' });
  doc.text('FINAL BILL', colBillRightX, hdrTextY, { align: 'right' });
  y += tableHeaderH;

  // Reserve room for Paint & Color Spec Log (~175pt) + footer (~36pt) so everything fits on 1 page
  const maxProjectsBottomY = 540;
  const rowH = 18;
  const maxVisibleProjects = Math.max(1, Math.floor((maxProjectsBottomY - y) / rowH));

  if (projectRows.length === 0) {
    doc.setFillColor(250, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.rect(margin, y, contentWidth, 22, 'FD');
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(8);
    doc.setTextColor(120, 130, 145);
    doc.text('No projects created for this customer yet.', margin + 8, y + 14);
    y += 26;
  } else {
    const shownProjects = projectRows.slice(0, maxVisibleProjects);
    shownProjects.forEach((row, idx) => {
      if (idx % 2 === 1) {
        doc.setFillColor(248, 250, 252);
        doc.rect(margin, y, contentWidth, rowH, 'F');
      }
      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.5);
      doc.line(margin, y + rowH, rightMargin, y + rowH);

      const textY = y + 12;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.6);
      doc.setTextColor(17, 17, 17);
      doc.text(truncateToWidth(doc, row.title, 114), colNameX, textY);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.2);
      doc.setTextColor(71, 85, 105);
      doc.text(truncateToWidth(doc, row.dateText, 68), colDateX, textY);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.9);
      doc.setTextColor(51, 65, 85);
      doc.text(truncateToWidth(doc, row.statusLabel.toUpperCase(), 54), colStatX, textY);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.2);
      doc.setTextColor(55, 65, 81);
      doc.text(truncateToWidth(doc, row.scopeSummary, 154), colScopeX, textY);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.6);
      doc.setTextColor(30, 30, 30);
      doc.text(`$${row.estGross.toLocaleString()}`, colEstRightX, textY, { align: 'right' });

      if (row.billGross !== null) {
        doc.setTextColor(22, 130, 60);
        doc.text(`$${row.billGross.toLocaleString()}`, colBillRightX, textY, { align: 'right' });
      } else {
        doc.setFont('helvetica', 'normal');
        doc.setTextColor(148, 163, 184);
        doc.text('—', colBillRightX, textY, { align: 'right' });
      }

      y += rowH;
    });

    if (projectRows.length > shownProjects.length) {
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(7.2);
      doc.setTextColor(100, 116, 139);
      doc.text(
        `+ ${projectRows.length - shownProjects.length} additional project(s) stored in app folder`,
        margin + 5,
        y + 10
      );
      y += 14;
    }
  }

  y += 16;

  // =========================================================================
  // SECTION 4: SAVED PAINT & COLOR SPEC LOG (OMITTING BLANK FIELDS)
  // =========================================================================
  interface SpecLogRow {
    projectTitle: string;
    roomName: string;
    specSummary: string;
  }

  const specRows: SpecLogRow[] = [];
  projectRows.forEach((proj) => {
    (proj.activeSnap.rooms || []).forEach((room, rIdx) => {
      const prod = cleanOptionalSpec(room.prod);
      const color = cleanOptionalSpec(room.color);
      const sheen = cleanOptionalSpec(room.sheen);
      // Omit rooms that have zero recorded product/color/sheen specs
      const specParts = [prod, color, sheen].filter(Boolean);
      if (specParts.length === 0) return;

      specRows.push({
        projectTitle: proj.title,
        roomName: (room.n || '').trim() || `Room #${rIdx + 1}`,
        specSummary: specParts.join('  •  '),
      });
    });
  });

  drawCompactSectionHeader(
    `SAVED PAINT & COLOR SPEC LOG (${specRows.length})`
  );

  const footerReservedY = pageHeight - 36; // 756 pt
  const specRowH = 15.5;

  if (specRows.length === 0) {
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(margin, y, contentWidth, 24, 3, 3, 'FD');
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(7.8);
    doc.setTextColor(120, 130, 145);
    doc.text(
      'No paint products, colors, or sheens logged yet. Recorded room specs will appear here automatically.',
      margin + 8,
      y + 15
    );
  } else {
    // Table header for Paint & Color Log
    doc.setFillColor(241, 245, 249);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.5);
    doc.rect(margin, y, contentWidth, 14, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.8);
    doc.setTextColor(51, 65, 85);
    doc.text('ROOM / PROJECT', margin + 6, y + 9.5);
    doc.text('PAINT PRODUCT  •  COLOR  •  SHEEN', margin + 195, y + 9.5);
    y += 14;

    const maxSpecRows = Math.max(
      1,
      Math.floor((footerReservedY - 12 - y) / specRowH)
    );
    const shownSpecs = specRows.slice(0, maxSpecRows);

    shownSpecs.forEach((sp, idx) => {
      if (idx % 2 === 1) {
        doc.setFillColor(248, 250, 252);
        doc.rect(margin, y, contentWidth, specRowH, 'F');
      }
      doc.setDrawColor(235, 238, 242);
      doc.line(margin, y + specRowH, rightMargin, y + specRowH);

      const roomLabel =
        projectRows.length > 1 ? `${sp.roomName} (${sp.projectTitle})` : sp.roomName;

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.4);
      doc.setTextColor(17, 17, 17);
      doc.text(truncateToWidth(doc, roomLabel, 182), margin + 6, y + 10.5);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.4);
      doc.setTextColor(51, 65, 85);
      doc.text(
        truncateToWidth(doc, sp.specSummary, contentWidth - 202),
        margin + 195,
        y + 10.5
      );

      y += specRowH;
    });

    if (specRows.length > shownSpecs.length) {
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(7);
      doc.setTextColor(100, 116, 139);
      doc.text(
        `+ ${specRows.length - shownSpecs.length} more recorded room paint spec(s)`,
        margin + 6,
        y + 10
      );
    }
  }

  // =========================================================================
  // SINGLE-PAGE BRANDED FOOTER
  // =========================================================================
  const footerY = pageHeight - 24;
  doc.setDrawColor(241, 196, 15);
  doc.setLineWidth(1.2);
  doc.line(margin, footerY - 10, rightMargin, footerY - 10);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.2);
  doc.setTextColor(35, 35, 40);
  doc.text(
    `KRUEGER PAINTING  •  MASTER CUSTOMER RECORD  •  ${KRUEGER_PHONE}  •  ${KRUEGER_WEBSITE}`,
    margin,
    footerY
  );
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(100, 116, 139);
  doc.text('Page 1 of 1', rightMargin, footerY, { align: 'right' });

  const blob = doc.output('blob');
  const blobUrl = URL.createObjectURL(blob);
  const dataUrl = doc.output('dataurlstring');

  const cleanCustName =
    (customer.name || 'Client')
      .trim()
      .replace(/[^a-zA-Z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'Client';
  const fileName = `Krueger-Painting-Customer-Record-${cleanCustName}.pdf`;

  return {
    doc,
    blob,
    blobUrl,
    dataUrl,
    fileName,
    grossTotal: totalFinalBilled > 0 ? totalFinalBilled : totalEstimated,
    balanceDue: totalBalanceDue,
  };
}

/**
 * Generates an accountant-ready black-and-yellow Krueger Painting Annual Tax Summary PDF
 * containing:
 *  1) Annual Executive Summary (Gross Receipts, Coatings/Materials, Sundries, Business Mileage, Net Profit)
 *  2) Month-by-Month Revenue & Materials Breakdown (Jan–Dec)
 *  3) Complete Itemized Job & Mileage Log (Origin: 2119 Barton Ave, West Bend, WI 53090)
 */
export async function generateAnnualTaxPdf(
  report: AnnualTaxReportData,
  settings: PrintSettings,
  customLogoBase64?: string
): Promise<GeneratedPdfResult> {
  const doc = new jsPDF({ unit: 'pt', format: 'letter', orientation: 'portrait' });
  const pageWidth = doc.internal.pageSize.getWidth(); // 612 pt
  const pageHeight = doc.internal.pageSize.getHeight(); // 792 pt
  const margin = 38;
  const rightMargin = pageWidth - margin;
  const contentWidth = rightMargin - margin; // 536 pt
  const bottomLimit = pageHeight - 48;

  const fmtMoney = (n: number) => {
    const rounded = Math.round(n || 0);
    return rounded < 0 ? `-$${Math.abs(rounded).toLocaleString()}` : `$${rounded.toLocaleString()}`;
  };

  const fmtShortDate = (iso: string) => {
    if (!iso || iso.length < 10) return iso || '—';
    const [yr, mo, dy] = iso.slice(0, 10).split('-');
    return `${parseInt(mo, 10)}/${parseInt(dy, 10)}/${yr}`;
  };

  let y = await drawBrandedBlackHeader(doc, settings, {
    pageWidth,
    margin,
    docBadge: `ANNUAL TAX ${report.year}`,
    customLogoBase64,
  });

  const drawSectionBar = (title: string, subtitle?: string) => {
    doc.setFillColor(17, 17, 17);
    doc.rect(margin, y, contentWidth, 20, 'F');
    doc.setFillColor(241, 196, 15);
    doc.rect(margin, y, 4, 20, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(241, 196, 15);
    doc.text(title, margin + 10, y + 13);

    if (subtitle) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(210, 210, 210);
      doc.text(subtitle, rightMargin - 8, y + 13, { align: 'right' });
    }
    y += 26;
  };

  const ensureSpace = (needed: number, onNewPage?: () => void) => {
    if (y + needed > bottomLimit) {
      doc.addPage();
      y = 38;
      if (onNewPage) onNewPage();
    }
  };

  // Document Subtitle Line
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(17, 17, 17);
  doc.text(`YEAR-END TAX & ACCOUNTANT SUMMARY — TAX YEAR ${report.year}`, margin, y);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(95, 102, 115);
  doc.text(
    `Generated ${getLocalTodayIso()}  •  Mileage Origin: ${TAX_MILEAGE_ORIGIN}`,
    margin,
    y + 12
  );
  y += 24;

  // =========================================================================
  // SECTION 1: ANNUAL EXECUTIVE SUMMARY
  // =========================================================================
  drawSectionBar(
    `1. ANNUAL EXECUTIVE SUMMARY (${report.year})`,
    `${report.totalCompletedJobs} Completed ${report.totalCompletedJobs === 1 ? 'Job' : 'Jobs'}`
  );

  const summaryRows: Array<{ label: string; value: string; sub?: string; bold?: boolean }> = [
    {
      label: 'Gross Receipts / Revenue',
      value: fmtMoney(report.grossRevenue),
      sub: `${report.totalCompletedJobs} completed / billed ${report.totalCompletedJobs === 1 ? 'project' : 'projects'}`,
      bold: true,
    },
    {
      label: 'Actual Paint & Materials Cost',
      value: `-${fmtMoney(report.paintAndMaterialsCost)}`,
      sub: report.usingSupplierOverride
        ? 'Year-End Supplier Statement Override'
        : 'Actual out-of-pocket store spend logged across jobs',
    },
    {
      label: 'Sundries & Other Materials',
      value: `-${fmtMoney(report.sundriesCost)}`,
      sub: 'Prep materials & job sundries',
    },
    {
      label: 'Net Income (Before Mileage)',
      value: fmtMoney(report.netIncomeBeforeMileage),
      sub: 'Gross receipts minus actual materials & sundries',
      bold: true,
    },
    {
      label: `Business Mileage Total (${report.totalBusinessMiles.toFixed(1)} mi @ $${formatIrsRate(report.irsMileageRate)}/mi)`,
      value: `-${fmtMoney(report.estMileageDeduction)}`,
      sub: `Est. IRS mileage deduction from ${TAX_MILEAGE_ORIGIN}`,
    },
  ];

  const rowH = 19;
  const boxTop = y;
  summaryRows.forEach((row, idx) => {
    if (idx % 2 === 1) {
      doc.setFillColor(249, 248, 244);
      doc.rect(margin, y, contentWidth, rowH, 'F');
    }
    doc.setFont('helvetica', row.bold ? 'bold' : 'normal');
    doc.setFontSize(8.8);
    doc.setTextColor(17, 17, 17);
    doc.text(row.label, margin + 8, y + 12.5);
    const labelW = doc.getTextWidth(row.label);

    if (row.sub) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.2);
      doc.setTextColor(110, 116, 128);
      const subStartX = margin + 14 + labelW;
      const maxSubW = rightMargin - 76 - subStartX;
      if (maxSubW > 55) {
        doc.text(truncateToWidth(doc, `(${row.sub})`, maxSubW), subStartX, y + 12.5);
      }
    }

    doc.setFont('helvetica', row.bold ? 'bold' : 'normal');
    doc.setFontSize(9.2);
    doc.setTextColor(17, 17, 17);
    doc.text(row.value, rightMargin - 8, y + 12.5, { align: 'right' });

    doc.setDrawColor(230, 226, 214);
    doc.setLineWidth(0.4);
    doc.line(margin, y + rowH, rightMargin, y + rowH);
    y += rowH;
  });

  // Outer border on executive summary rows
  doc.setDrawColor(195, 190, 175);
  doc.setLineWidth(0.75);
  doc.rect(margin, boxTop, contentWidth, y - boxTop, 'S');

  // Gold Net Profit Banner
  y += 4;
  doc.setFillColor(241, 196, 15);
  doc.rect(margin, y, contentWidth, 24, 'F');
  doc.setDrawColor(59, 43, 29);
  doc.setLineWidth(1);
  doc.rect(margin, y, contentWidth, 24, 'S');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(17, 17, 17);
  doc.text(`ESTIMATED NET PROFIT (${report.year})`, margin + 10, y + 15.5);
  doc.setFontSize(12);
  doc.text(fmtMoney(report.netProfitAfterMileage), rightMargin - 10, y + 16, { align: 'right' });
  y += 34;

  // =========================================================================
  // SECTION 2: MONTH-BY-MONTH REVENUE & MATERIALS BREAKDOWN (JAN–DEC)
  // =========================================================================
  ensureSpace(240);
  drawSectionBar('2. MONTH-BY-MONTH REVENUE & MATERIALS BREAKDOWN', 'January – December');

  const mCols = {
    month: margin + 6,
    jobs: margin + 135,
    gross: margin + 215,
    coatings: margin + 295,
    sundries: margin + 370,
    miles: margin + 440,
    net: rightMargin - 6,
  };

  // Header row
  doc.setFillColor(243, 241, 234);
  doc.rect(margin, y, contentWidth, 16, 'F');
  doc.setDrawColor(200, 194, 178);
  doc.setLineWidth(0.6);
  doc.rect(margin, y, contentWidth, 16, 'S');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(35, 35, 40);
  doc.text('MONTH', mCols.month, y + 11);
  doc.text('JOBS', mCols.jobs, y + 11, { align: 'right' });
  doc.text('GROSS REV', mCols.gross, y + 11, { align: 'right' });
  doc.text('ACTUAL MATS', mCols.coatings, y + 11, { align: 'right' });
  doc.text('SUNDRIES', mCols.sundries, y + 11, { align: 'right' });
  doc.text('MILES', mCols.miles, y + 11, { align: 'right' });
  doc.text('NET (PRE-MI)', mCols.net, y + 11, { align: 'right' });
  y += 16;

  const mRowH = 14.5;
  report.months.forEach((m, idx) => {
    if (idx % 2 === 1) {
      doc.setFillColor(250, 249, 245);
      doc.rect(margin, y, contentWidth, mRowH, 'F');
    }
    const hasActivity = m.jobCount > 0 || m.businessMiles > 0;
    doc.setFont('helvetica', hasActivity ? 'bold' : 'normal');
    doc.setFontSize(7.8);
    doc.setTextColor(hasActivity ? 17 : 135, hasActivity ? 17 : 140, hasActivity ? 17 : 148);
    doc.text(m.monthName, mCols.month, y + 10.5);
    doc.setFont('helvetica', 'normal');
    doc.text(String(m.jobCount), mCols.jobs, y + 10.5, { align: 'right' });
    doc.text(fmtMoney(m.grossRevenue), mCols.gross, y + 10.5, { align: 'right' });
    doc.text(fmtMoney(m.paintAndMaterialsCost), mCols.coatings, y + 10.5, { align: 'right' });
    doc.text(fmtMoney(m.sundriesCost), mCols.sundries, y + 10.5, { align: 'right' });
    doc.text(m.businessMiles.toFixed(1), mCols.miles, y + 10.5, { align: 'right' });
    doc.setFont('helvetica', hasActivity ? 'bold' : 'normal');
    doc.text(fmtMoney(m.netBeforeMileage), mCols.net, y + 10.5, { align: 'right' });

    doc.setDrawColor(232, 230, 222);
    doc.setLineWidth(0.35);
    doc.line(margin, y + mRowH, rightMargin, y + mRowH);
    y += mRowH;
  });

  // Annual Total Footer Row
  doc.setFillColor(17, 17, 17);
  doc.rect(margin, y, contentWidth, 17, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(241, 196, 15);
  doc.text(`ANNUAL TOTAL (${report.year})`, mCols.month, y + 11.5);
  doc.setTextColor(255, 255, 255);
  doc.text(String(report.totalCompletedJobs), mCols.jobs, y + 11.5, { align: 'right' });
  doc.text(fmtMoney(report.grossRevenue), mCols.gross, y + 11.5, { align: 'right' });
  doc.text(fmtMoney(report.paintAndMaterialsCost), mCols.coatings, y + 11.5, { align: 'right' });
  doc.text(fmtMoney(report.sundriesCost), mCols.sundries, y + 11.5, { align: 'right' });
  doc.text(report.totalBusinessMiles.toFixed(1), mCols.miles, y + 11.5, { align: 'right' });
  doc.setTextColor(241, 196, 15);
  doc.text(fmtMoney(report.netIncomeBeforeMileage), mCols.net, y + 11.5, { align: 'right' });
  y += 22;

  if (report.usingSupplierOverride) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(7.2);
    doc.setTextColor(95, 102, 115);
    doc.text(
      `* Annual Actual Materials total (${fmtMoney(report.paintAndMaterialsCost)}) uses Year-End Supplier Statement Override (per-job logged total: ${fmtMoney(report.jobLoggedMaterialsTotal)}).`,
      margin,
      y + 4
    );
    y += 12;
  } else {
    y += 6;
  }

  // =========================================================================
  // SECTION 3: COMPLETE ITEMIZED JOB & MILEAGE LOG
  // =========================================================================
  const jCols = {
    date: margin + 5,
    customer: margin + 62,
    address: margin + 178,
    gross: margin + 394,
    mats: margin + 464,
    miles: rightMargin - 5,
  };

  const drawJobLogHeader = () => {
    doc.setFillColor(243, 241, 234);
    doc.rect(margin, y, contentWidth, 16, 'F');
    doc.setDrawColor(200, 194, 178);
    doc.setLineWidth(0.6);
    doc.rect(margin, y, contentWidth, 16, 'S');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(35, 35, 40);
    doc.text('DATE', jCols.date, y + 11);
    doc.text('CUSTOMER', jCols.customer, y + 11);
    doc.text('CITY / ADDRESS', jCols.address, y + 11);
    doc.text('GROSS PAID', jCols.gross, y + 11, { align: 'right' });
    doc.text('ACTUAL MATS', jCols.mats, y + 11, { align: 'right' });
    doc.text('TOTAL MILES', jCols.miles, y + 11, { align: 'right' });
    y += 16;
  };

  ensureSpace(75);
  drawSectionBar(
    `3. ITEMIZED JOB & MILEAGE LOG (${report.year})`,
    `Origin: ${TAX_MILEAGE_ORIGIN}`
  );
  drawJobLogHeader();

  if (report.jobs.length === 0) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(8.5);
    doc.setTextColor(110, 116, 128);
    doc.text(`No completed or billed jobs recorded for tax year ${report.year}.`, margin + 8, y + 14);
    y += 24;
  } else {
    const jRowH = 15.5;
    report.jobs.forEach((jobRow, idx) => {
      ensureSpace(jRowH + 6, () => {
        drawSectionBar(
          `3. ITEMIZED JOB & MILEAGE LOG (${report.year}) — CONTINUED`,
          `Origin: ${TAX_MILEAGE_ORIGIN}`
        );
        drawJobLogHeader();
      });

      if (idx % 2 === 1) {
        doc.setFillColor(250, 249, 245);
        doc.rect(margin, y, contentWidth, jRowH, 'F');
      }

      const matsTotal = jobRow.coatingsCost + jobRow.sundriesCost;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.6);
      doc.setTextColor(55, 65, 81);
      doc.text(fmtShortDate(jobRow.dateIso), jCols.date, y + 11);

      doc.setFont('helvetica', 'bold');
      doc.setTextColor(17, 17, 17);
      doc.text(truncateToWidth(doc, jobRow.customerName, 110), jCols.customer, y + 11);

      doc.setFont('helvetica', 'normal');
      doc.setTextColor(75, 85, 99);
      doc.text(truncateToWidth(doc, jobRow.cityOrAddress, 155), jCols.address, y + 11);

      doc.setFont('helvetica', 'bold');
      doc.setTextColor(17, 17, 17);
      doc.text(fmtMoney(jobRow.grossPaid), jCols.gross, y + 11, { align: 'right' });

      doc.setFont('helvetica', 'normal');
      doc.text(fmtMoney(matsTotal), jCols.mats, y + 11, { align: 'right' });

      doc.text(`${jobRow.roundTripMiles.toFixed(1)} mi`, jCols.miles, y + 11, { align: 'right' });

      doc.setDrawColor(232, 230, 222);
      doc.setLineWidth(0.35);
      doc.line(margin, y + jRowH, rightMargin, y + jRowH);
      y += jRowH;
    });

    // Itemized Log Total Footer
    ensureSpace(24);
    doc.setFillColor(17, 17, 17);
    doc.rect(margin, y, contentWidth, 17, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.8);
    doc.setTextColor(241, 196, 15);
    doc.text(
      `TOTAL (${report.jobs.length} ${report.jobs.length === 1 ? 'JOB' : 'JOBS'})`,
      jCols.date,
      y + 11.5
    );
    doc.setTextColor(255, 255, 255);
    doc.text(fmtMoney(report.grossRevenue), jCols.gross, y + 11.5, { align: 'right' });
    doc.text(fmtMoney(report.totalMaterialsAndSundries), jCols.mats, y + 11.5, { align: 'right' });
    doc.setTextColor(241, 196, 15);
    doc.text(`${report.totalBusinessMiles.toFixed(1)} mi`, jCols.miles, y + 11.5, {
      align: 'right',
    });
    y += 24;
  }

  // Optional Standalone Business Trips (supply runs / estimates logged separately from jobs)
  if (report.standaloneMileageTrips.length > 0) {
    ensureSpace(46);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(17, 17, 17);
    doc.text(
      `Additional Logged Business Mileage Trips (${report.standaloneMileageTrips.length})`,
      margin,
      y + 8
    );
    y += 14;

    report.standaloneMileageTrips.forEach((trip) => {
      ensureSpace(15);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(55, 65, 81);
      doc.text(fmtShortDate(trip.date), jCols.date, y + 9);
      doc.text(
        truncateToWidth(doc, trip.purpose || trip.customerName || 'Business Trip', 370),
        jCols.customer,
        y + 9
      );
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(17, 17, 17);
      doc.text(`${(Number(trip.miles) || 0).toFixed(1)} mi`, jCols.miles, y + 9, { align: 'right' });
      y += 13;
    });
  }

  // =========================================================================
  // BRANDED FOOTER ON EVERY PAGE
  // =========================================================================
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    const footerY = pageHeight - 22;
    doc.setDrawColor(241, 196, 15);
    doc.setLineWidth(1.2);
    doc.line(margin, footerY - 10, rightMargin, footerY - 10);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(35, 35, 40);
    doc.text(
      `KRUEGER PAINTING  •  ANNUAL TAX SUMMARY ${report.year}  •  ${KRUEGER_PHONE}  •  ${KRUEGER_WEBSITE}`,
      margin,
      footerY
    );
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(100, 116, 139);
    doc.text(`Page ${p} of ${totalPages}`, rightMargin, footerY, { align: 'right' });
  }

  const blob = doc.output('blob');
  const blobUrl = URL.createObjectURL(blob);
  const dataUrl = doc.output('dataurlstring');
  const fileName = `Krueger-Painting-Annual-Tax-Report-${report.year}.pdf`;

  return {
    doc,
    blob,
    blobUrl,
    dataUrl,
    fileName,
    grossTotal: report.grossRevenue,
    balanceDue: 0,
  };
}



