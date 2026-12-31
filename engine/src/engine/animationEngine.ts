import {
  type AnimationEffect,
  type AnimationStep,
  type SlideElement,
  isEntranceEffect,
  isExitEffect,
} from '../parser/types';
import { countEquationLines } from '../utils/latexRender';

export interface ScheduledAnimation extends AnimationStep {
  /** 1-based click step index (first click for byLine animations) */
  clickStep: number;
  /** Last click step index (equals clickStep unless byLine expands across multiple lines) */
  endClickStep: number;
  /** Number of lines revealed by this step (1 for normal animations) */
  lineCount: number;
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
}

/** Build a map of elementId -> line count for multi-line equations on a slide. */
export function getSlideLineCounts(elements: SlideElement[]): Record<string, number> {
  const map: Record<string, number> = {};
  for (const el of elements) {
    if (el.type === 'equation') {
      map[el.id] = countEquationLines(el.content);
    }
  }
  return map;
}

/**
 * Group a slide's linear animation queue into PowerPoint-style click steps.
 */
export function buildAnimationSchedule(
  animations: AnimationStep[],
  lineCounts?: Record<string, number>
): {
  scheduled: ScheduledAnimation[];
  totalSteps: number;
} {
  const scheduled: ScheduledAnimation[] = [];
  let currentClickStep = 0;
  let prevStartDelay = 0;
  let prevEndDelay = 0;

  for (let i = 0; i < animations.length; i++) {
    const anim = animations[i];
    let computedDelay = anim.delay;

    if (i === 0 || anim.trigger === 'on-click') {
      currentClickStep++;
      computedDelay = anim.delay;
    } else if (anim.trigger === 'with-previous') {
      computedDelay = prevStartDelay + anim.delay;
    } else if (anim.trigger === 'after-previous') {
      computedDelay = prevEndDelay + anim.delay;
    }

    const lines =
      anim.byLine && isEntranceEffect(anim.effect)
        ? Math.max(1, lineCounts?.[anim.targetId] ?? 1)
        : 1;

    const startClickStep = currentClickStep;
    const endClickStep = startClickStep + lines - 1;
    currentClickStep = endClickStep;

    prevStartDelay = computedDelay;
    prevEndDelay = computedDelay + anim.duration;

    scheduled.push({
      ...anim,
      clickStep: startClickStep,
      endClickStep,
      lineCount: lines,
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
 * @param elementIds All element IDs on the slide
 * @param animations The slide's animation queue
 * @param currentStep 0 = initial state before first click; 1..totalSteps = after click N
 * @param playTransition True when advancing forward or previewing a step
 * @param lineCounts Optional map of elementId -> line count for byLine equations
 */
export function computeSlideElementStates(
  elementIds: string[],
  animations: AnimationStep[],
  currentStep: number,
  playTransition: boolean,
  lineCounts?: Record<string, number>
): Record<string, ElementRenderState> {
  const { scheduled } = buildAnimationSchedule(animations, lineCounts);
  const states: Record<string, ElementRenderState> = {};

  for (const elId of elementIds) {
    const elAnims = scheduled.filter((a) => a.targetId === elId);

    // PowerPoint rule: if an element's first animation is an entrance, it starts hidden.
    // Otherwise (no animations, or only exit animations), it starts visible.
    let visible = elAnims.length === 0 ? true : !isEntranceEffect(elAnims[0].effect);
    let activeEffect: AnimationEffect | undefined;
    let duration: number | undefined;
    let delay: number | undefined;
    let animKey: string | undefined;
    let revealedLines: number | undefined;
    let enteringLine: number | undefined;

    for (const anim of elAnims) {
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
            // Only play container entrance on line 1; subsequent lines fade in cleanly inside the box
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
    };
  }

  return states;
}
