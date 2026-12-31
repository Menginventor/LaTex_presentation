import {
  type AnimationEffect,
  type AnimationStep,
  type SlideElement,
  isEntranceEffect,
  isExitEffect,
} from '../parser/types';
import {
  countEquationLines,
  getMorphAutoSteps,
  hasMorphStages,
  splitMorphStages,
} from '../utils/latexRender';

export interface ScheduledAnimation extends AnimationStep {
  /** 1-based click step index (first click for byLine/morph animations) */
  clickStep: number;
  /** Last click step index (equals clickStep unless byLine/morph expands across multiple clicks) */
  endClickStep: number;
  /** Number of clicks/lines consumed by this animation step */
  lineCount: number;
  /** Number of morph stages (for effect === 'morph') */
  morphStageCount?: number;
  /** Computed delay in ms relative to when this clickStep starts */
  computedDelay: number;
}

export interface ElementRenderState {
  visible: boolean;
  /** Active animation playing on the current step (when advancing forward) */
  activeEffect?: AnimationEffect;
  duration?: number;
  delay?: number;
  /** Unique key to retrigger CSS animation cleanly */
  animKey?: string;
  /** For byLine equation animations: how many lines (1..N) are currently revealed */
  revealedLines?: number;
  /** For byLine equation animations: the 1-based line currently fading in */
  enteringLine?: number;
  /** For action equations (\morphstep + effect=morph): active 0-based stage index */
  morphStage?: number;
  /** Transition duration (ms) when morphing to a new stage */
  morphDuration?: number;
  /** Optional delay (ms) before morph/highlight starts (for after-previous / delay) */
  morphDelay?: number;
}

export interface SlideElementCounts {
  lines: Record<string, number>;
  morphStages: Record<string, number>;
  morphAutoSteps?: Record<string, boolean[]>;
}

/** Build maps of elementId -> line count and morph stage count for equations and morphing text on a slide. */
export function getSlideLineCounts(elements: SlideElement[]): SlideElementCounts {
  const lines: Record<string, number> = {};
  const morphStages: Record<string, number> = {};
  const morphAutoSteps: Record<string, boolean[]> = {};
  for (const el of elements) {
    if (el.type === 'equation') {
      lines[el.id] = countEquationLines(el.content);
      morphStages[el.id] = splitMorphStages(el.content).length;
      if (hasMorphStages(el.content)) {
        morphAutoSteps[el.id] = getMorphAutoSteps(el.content);
      }
    } else if (el.type === 'text' && hasMorphStages(el.content)) {
      morphStages[el.id] = splitMorphStages(el.content).length;
      morphAutoSteps[el.id] = getMorphAutoSteps(el.content);
    }
  }
  return { lines, morphStages, morphAutoSteps };
}

/**
 * Group a slide's linear animation queue into PowerPoint-style click steps.
 */
export function buildAnimationSchedule(
  animations: AnimationStep[],
  counts?: SlideElementCounts
): {
  scheduled: ScheduledAnimation[];
  totalSteps: number;
} {
  const scheduled: ScheduledAnimation[] = [];
  let currentClickStep = 0;
  let prevStartClickStep = 0;
  let prevStartDelay = 0;
  let prevEndDelay = 0;

  for (let i = 0; i < animations.length; i++) {
    const anim = animations[i];
    let computedDelay = anim.delay;
    let startClickStep: number;

    if (i === 0 || anim.trigger === 'on-click') {
      currentClickStep++;
      startClickStep = currentClickStep;
      computedDelay = anim.delay;
    } else if (anim.trigger === 'with-previous') {
      startClickStep = prevStartClickStep;
      computedDelay = prevStartDelay + anim.delay;
    } else {
      startClickStep = currentClickStep;
      computedDelay = prevEndDelay + anim.delay;
    }

    let stepSpan = 1;
    let morphStageCount: number | undefined;
    if (anim.effect === 'morph') {
      morphStageCount = Math.max(1, counts?.morphStages?.[anim.targetId] ?? 1);
      stepSpan = Math.max(1, morphStageCount - 1);
    } else if (anim.byLine && isEntranceEffect(anim.effect)) {
      stepSpan = Math.max(1, counts?.lines?.[anim.targetId] ?? 1);
    }

    const endClickStep = startClickStep + stepSpan - 1;
    currentClickStep = Math.max(currentClickStep, endClickStep);

    prevStartClickStep = startClickStep;
    prevStartDelay = computedDelay;
    prevEndDelay = computedDelay + anim.duration;

    scheduled.push({
      ...anim,
      clickStep: startClickStep,
      endClickStep,
      lineCount: stepSpan,
      morphStageCount,
      computedDelay,
    });
  }

  return {
    scheduled,
    totalSteps: currentClickStep,
  };
}

/**
 * Compute every element's visibility and active animation for a given click step.
 */
export function computeSlideElementStates(
  elementIds: string[],
  animations: AnimationStep[],
  currentStep: number,
  playTransition: boolean,
  counts?: SlideElementCounts
): Record<string, ElementRenderState> {
  const { scheduled } = buildAnimationSchedule(animations, counts);
  const states: Record<string, ElementRenderState> = {};

  for (const elId of elementIds) {
    const elAnims = scheduled.filter((a) => a.targetId === elId);

    // PowerPoint rule: if an element's first animation is an entrance, it starts hidden.
    // Otherwise (no animations, morph-only, or exit-only), it starts visible.
    let visible = elAnims.length === 0 ? true : !isEntranceEffect(elAnims[0].effect);
    let activeEffect: AnimationEffect | undefined;
    let duration: number | undefined;
    let delay: number | undefined;
    let animKey: string | undefined;
    let revealedLines: number | undefined;
    let enteringLine: number | undefined;
    let morphStage: number | undefined;
    let morphDuration: number | undefined;
    let morphDelay: number | undefined;

    for (const anim of elAnims) {
      if (anim.effect === 'morph') {
        const totalStages = anim.morphStageCount ?? 1;
        if (currentStep < anim.clickStep) {
          morphStage = 0;
        } else if (currentStep <= anim.endClickStep) {
          morphStage = Math.min(totalStages - 1, currentStep - anim.clickStep + 1);
          morphDuration = playTransition ? anim.duration : 0;
          morphDelay = playTransition ? anim.computedDelay : 0;
        } else {
          morphStage = totalStages - 1;
        }
        continue;
      }

      if (anim.byLine && anim.lineCount > 1 && isEntranceEffect(anim.effect)) {
        if (currentStep < anim.clickStep) {
          visible = false;
          revealedLines = 0;
        } else if (currentStep <= anim.endClickStep) {
          visible = true;
          const lineIdx = currentStep - anim.clickStep + 1;
          revealedLines = lineIdx;
          if (playTransition) {
            enteringLine = lineIdx;
            duration = anim.duration;
            if (lineIdx === 1) {
              activeEffect = anim.effect;
              delay = anim.computedDelay;
              animKey = `${anim.id}-step-${currentStep}`;
            }
          }
        } else {
          visible = true;
          revealedLines = anim.lineCount;
        }
        continue;
      }

      if (anim.clickStep < currentStep) {
        if (isEntranceEffect(anim.effect)) visible = true;
        if (isExitEffect(anim.effect)) visible = false;
      } else if (anim.clickStep === currentStep) {
        if (isEntranceEffect(anim.effect)) visible = true;
        if (isExitEffect(anim.effect)) visible = false;

        if (playTransition) {
          activeEffect = anim.effect;
          duration = anim.duration;
          delay = anim.computedDelay;
          animKey = `${anim.id}-step-${currentStep}`;
        }
      }
    }

    states[elId] = {
      visible,
      activeEffect,
      duration,
      delay,
      animKey,
      revealedLines,
      enteringLine,
      morphStage,
      morphDuration,
      morphDelay,
    };
  }

  return states;
}

/**
 * If any active morph animation at `currentStep` sits on a stage terminated by `\morphauto`,
 * return the wait delay (ms) after which playback should automatically advance to `currentStep + 1`.
 * Returns `null` if the slide should wait for a manual click.
 */
export function getAutoContinueDelay(
  animations: AnimationStep[],
  currentStep: number,
  counts?: SlideElementCounts
): number | null {
  if (currentStep <= 0) return null;
  const { scheduled, totalSteps } = buildAnimationSchedule(animations, counts);
  if (currentStep >= totalSteps) return null;

  let waitMs: number | null = null;
  for (const anim of scheduled) {
    if (anim.effect !== 'morph') continue;
    const autoMask = counts?.morphAutoSteps?.[anim.targetId];
    if (!autoMask) continue;
    if (currentStep >= anim.clickStep && currentStep <= anim.endClickStep) {
      const stageIdx = currentStep - anim.clickStep + 1;
      if (autoMask[stageIdx]) {
        const finishMs = anim.computedDelay + Math.max(250, anim.duration) + 80;
        waitMs = waitMs === null ? finishMs : Math.max(waitMs, finishMs);
      }
    }
  }
  return waitMs;
}

/**
 * Compute the previous manual resting step when stepping backward,
 * skipping over transient `\morphauto` stages so Back doesn't re-trigger auto-advance.
 */
export function getPrevManualStep(
  animations: AnimationStep[],
  currentStep: number,
  counts?: SlideElementCounts
): number {
  let s = Math.max(0, currentStep - 1);
  while (s > 0 && getAutoContinueDelay(animations, s, counts) !== null) {
    s--;
  }
  return s;
}
