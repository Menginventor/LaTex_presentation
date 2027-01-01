import type { PresentationDeck, Slide, SlideElement } from './types';

interface SectionSummary {
  num: number;
  introSlideIndex: number;
  title: string;
  subsections: { num: number; title: string; slideIndices: number[] }[];
  visibleSlideIndices: number[];
}

function escapeLatexText(s: string): string {
  return s.replace(/&/g, '\\&').replace(/%/g, '\\%');
}

function buildSectionIntroElements(sec: SectionSummary, theme: 'light' | 'dark'): SlideElement[] {
  const isDark = theme === 'dark';
  const titleColor = isDark ? '#f8fafc' : '#0f172a';
  const kickerColor = isDark ? '#60a5fa' : '#2563eb';
  const cardBg = isDark ? '#1e293b' : '#f8fafc';
  const bodyColor = isDark ? '#e2e8f0' : '#334155';
  const manySubs = sec.subsections.length >= 5;

  const els: SlideElement[] = [
    {
      id: `sec-${sec.num}-kicker`,
      type: 'text',
      x: 8,
      y: manySubs ? 14 : 20,
      w: 84,
      h: 7,
      content: `SECTION ${sec.num}`,
      fontSize: 18,
      color: kickerColor,
      align: 'center',
      bold: true,
    },
    {
      id: `sec-${sec.num}-title`,
      type: 'text',
      x: 6,
      y: manySubs ? 22 : 28,
      w: 88,
      h: manySubs ? 15 : 17,
      content: escapeLatexText(sec.title),
      fontSize: manySubs ? 36 : 40,
      color: titleColor,
      align: 'center',
      bold: true,
    },
  ];

  if (sec.subsections.length > 0) {
    const lines = sec.subsections.map(
      (sub) => `\\textbf{${sec.num}.${sub.num}} \\quad ${escapeLatexText(sub.title)}`
    );
    const boxY = manySubs ? 41 : 49;
    const boxH = manySubs
      ? Math.min(48, 8 + sec.subsections.length * 6.4)
      : Math.min(40, 10 + sec.subsections.length * 7.2);
    els.push({
      id: `sec-${sec.num}-outline`,
      type: 'text',
      x: manySubs ? 13 : 16,
      y: boxY,
      w: manySubs ? 74 : 68,
      h: boxH,
      content: lines.join(' \\\\ '),
      fontSize: manySubs ? 16 : 18,
      color: bodyColor,
      bg: cardBg,
      align: 'left',
    });
  } else {
    els.push({
      id: `sec-${sec.num}-count`,
      type: 'text',
      x: 24,
      y: 54,
      w: 52,
      h: 9,
      content: `${sec.visibleSlideIndices.length} slide${sec.visibleSlideIndices.length === 1 ? '' : 's'} in this section`,
      fontSize: 17,
      color: bodyColor,
      bg: cardBg,
      align: 'center',
    });
  }

  return els;
}

function buildTocElements(
  tocTitle: string,
  sections: SectionSummary[],
  theme: 'light' | 'dark'
): SlideElement[] {
  const isDark = theme === 'dark';
  const titleColor = isDark ? '#f8fafc' : '#0f172a';
  const textColor = isDark ? '#e2e8f0' : '#1e293b';
  const cardBgs = isDark
    ? ['#1e293b', '#172554', '#064e3b']
    : ['#f8fafc', '#eff6ff', '#ecfdf5'];

  const els: SlideElement[] = [
    {
      id: 'toc-title',
      type: 'text',
      x: 5,
      y: 4,
      w: 90,
      h: 9,
      content: escapeLatexText(tocTitle || 'Table of Contents'),
      fontSize: 32,
      color: titleColor,
      align: 'left',
      bold: true,
    },
  ];

  if (sections.length === 0) {
    els.push({
      id: 'toc-empty',
      type: 'text',
      x: 8,
      y: 25,
      w: 84,
      h: 14,
      content: 'Add \\\\section\\{Title\\} commands to populate the Table of Contents automatically.',
      fontSize: 18,
      color: textColor,
      bg: cardBgs[0],
      align: 'center',
    });
    return els;
  }

  const useTwoCols = sections.length >= 5;
  const leftCount = useTwoCols ? Math.ceil(sections.length / 2) : sections.length;
  const rowsPerCol = useTwoCols ? Math.max(leftCount, sections.length - leftCount) : sections.length;
  const topY = 15;
  const availH = 80;
  const gapY = 2.4;
  const cardH = Math.min(25, (availH - gapY * (rowsPerCol - 1)) / Math.max(1, rowsPerCol));

  sections.forEach((sec, idx) => {
    const isRight = useTwoCols && idx >= leftCount;
    const row = isRight ? idx - leftCount : idx;
    const x = useTwoCols ? (isRight ? 51.5 : 5) : 10;
    const w = useTwoCols ? 43.5 : 80;
    const y = topY + row * (cardH + gapY);

    let body = `\\textbf{${sec.num}. ${escapeLatexText(sec.title)}}`;
    if (sec.subsections.length > 0) {
      const subText = sec.subsections
        .map((sub) => `${sec.num}.${sub.num} ${escapeLatexText(sub.title)}`)
        .join(' · ');
      body += ` \\\\ \\textit{${subText}}`;
    } else {
      body += ` \\\\ \\textit{${sec.visibleSlideIndices.length} slide${sec.visibleSlideIndices.length === 1 ? '' : 's'}}`;
    }

    const fontSize =
      sec.subsections.length >= 5 ? 13 : rowsPerCol >= 4 ? 14 : 15;

    els.push({
      id: `toc-s${sec.num}`,
      type: 'text',
      x,
      y,
      w,
      h: cardH,
      content: body,
      fontSize,
      color: textColor,
      bg: cardBgs[row % cardBgs.length],
      align: 'left',
    });
  });

  return els;
}

/**
 * Resolve LaTeX \section, \subsection, \section*{}, and \tableofcontents across the deck:
 * - Auto-numbers visible slides sequentially (skipping disabled slides)
 * - Auto-generates Section Intro slide content and disables empty sections
 * - Auto-generates Table of Contents strictly from visible sections & subsections
 */
export function resolveDeckStructure(deck: PresentationDeck): PresentationDeck {
  const hasStructural = deck.slides.some(
    (s) => s.kind === 'toc' || s.kind === 'section-intro' || s.section !== undefined || s.subsection !== undefined
  );
  if (!hasStructural) return deck;

  const slides: Slide[] = deck.slides.map((s) => ({ ...s, autoNumber: undefined }));

  // Pass 1: collect raw sections and their visible slides/subsections
  const sections: SectionSummary[] = [];
  let activeSection: SectionSummary | null = null;
  let activeSub: { num: number; title: string; slideIndices: number[] } | null = null;

  for (let i = 0; i < slides.length; i++) {
    const s = slides[i];
    if (s.kind === 'toc') continue;

    if (s.kind === 'section-intro') {
      activeSection = {
        num: 0,
        introSlideIndex: i,
        title: s.section || s.title,
        subsections: [],
        visibleSlideIndices: [],
      };
      sections.push(activeSection);
      activeSub = null;
      continue;
    }

    // \section*{} ends numbered section for closing slides
    if (s.section === '') {
      activeSection = null;
      activeSub = null;
      continue;
    }

    if (!activeSection) continue;

    if (s.subsection) {
      activeSub = {
        num: 0,
        title: s.subsection,
        slideIndices: [],
      };
      activeSection.subsections.push(activeSub);
    }

    if (!s.disabled) {
      activeSection.visibleSlideIndices.push(i);
      if (activeSub) {
        activeSub.slideIndices.push(i);
      }
    }
  }

  // Pass 2: assign sequential numbers ONLY to sections & subsections that have >= 1 visible slide
  const visibleSections: SectionSummary[] = [];
  let secCounter = 0;

  for (const sec of sections) {
    const introSlide = slides[sec.introSlideIndex];
    if (sec.visibleSlideIndices.length === 0) {
      introSlide.disabled = true;
      introSlide.autoNumber = undefined;
      continue;
    }

    secCounter++;
    sec.num = secCounter;
    visibleSections.push(sec);

    // Filter to subsections with >= 1 visible slide and number them
    sec.subsections = sec.subsections.filter((sub) => sub.slideIndices.length > 0);
    sec.subsections.forEach((sub, idx) => {
      sub.num = idx + 1;
    });

    introSlide.disabled = false;
    introSlide.autoNumber = `${sec.num}.`;
    introSlide.title = sec.title;
    introSlide.elements = buildSectionIntroElements(sec, deck.theme);
    introSlide.animations = [];

    // Number visible slides in this section
    if (sec.subsections.length > 0) {
      const subBySlide = new Map<number, { num: number; idxInSub: number; totalInSub: number }>();
      for (const sub of sec.subsections) {
        sub.slideIndices.forEach((slideIdx, k) => {
          subBySlide.set(slideIdx, {
            num: sub.num,
            idxInSub: k + 1,
            totalInSub: sub.slideIndices.length,
          });
        });
      }
      let ungroupedIdx = 0;
      for (const slideIdx of sec.visibleSlideIndices) {
        const subInfo = subBySlide.get(slideIdx);
        if (subInfo) {
          slides[slideIdx].autoNumber =
            subInfo.totalInSub === 1
              ? `${sec.num}.${subInfo.num}`
              : `${sec.num}.${subInfo.num}.${subInfo.idxInSub}`;
        } else {
          ungroupedIdx++;
          slides[slideIdx].autoNumber = `${sec.num}.${ungroupedIdx}`;
        }
      }
    } else {
      sec.visibleSlideIndices.forEach((slideIdx, k) => {
        slides[slideIdx].autoNumber = `${sec.num}.${k + 1}`;
      });
    }
  }

  // Pass 3: populate all \tableofcontents slides from visibleSections
  for (let i = 0; i < slides.length; i++) {
    if (slides[i].kind === 'toc') {
      slides[i].elements = buildTocElements(slides[i].title, visibleSections, deck.theme);
      slides[i].animations = [];
    }
  }

  return { ...deck, slides };
}
