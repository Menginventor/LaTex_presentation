import {
  type AnimationEffect,
  type AnimationStep,
  isEntranceEffect,
  isExitEffect,
} from '../parser/types';

export interface ScheduledAnimation extends AnimationStep {
  /** 1-based click step index */
  clickStep: number;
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
}

/**
 * Group a slide's linear animation queue into PowerPoint-style click steps.
 */
export function buildAnimationSchedule(animations: AnimationStep[]): {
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

    prevStartDelay = computedDelay;
    prevEndDelay = computedDelay + anim.duration;

    scheduled.push({
      ...anim,
      clickStep: currentClickStep,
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
 */
export function computeSlideElementStates(
  elementIds: string[],
  animations: AnimationStep[],
  currentStep: number,
  playTransition: boolean
): Record<string, ElementRenderState> {
  const { scheduled } = buildAnimationSchedule(animations);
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

    for (const anim of elAnims) {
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
    };
  }

  return states;
}
