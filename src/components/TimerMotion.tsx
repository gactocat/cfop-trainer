'use client';

import { Component, createRef, type RefObject } from 'react';
import { placesOf, TimerMotionRun, type Places } from '@/lib/timer-motion';

interface Props {
  frame: RefObject<HTMLElement | null>;
  /** What the frame shows: a change of it moves everything there (lib/timer-motion.ts). */
  shows: string;
  /** Its moment and its guiding words: a change of these alone, as a press makes, touches little. */
  moment: string;
  /** The result on show, if any. */
  result: string | null;
}

/**
 * Plays a timer's frame from one state to the next. A class, as only a class is asked
 * just before the page is changed (getSnapshotBeforeUpdate), when everything is still where it was.
 * What goes is drawn in the box it renders, seen and pressed by nobody else.
 */
export class TimerMotion extends Component<Props> {
  private readonly gone = createRef<HTMLDivElement>();
  private run: TimerMotionRun | null = null;

  shouldComponentUpdate(next: Props) {
    return next.shows !== this.props.shows || next.moment !== this.props.moment;
  }

  getSnapshotBeforeUpdate(was: Readonly<Props>): Places | null {
    const frame = this.props.frame.current;
    if (!frame || !this.gone.current) return null;
    return placesOf(frame, { clear: this.run?.park(), quick: was.shows === this.props.shows, same: this.props.result !== null && was.result === this.props.result });
  }

  componentDidUpdate(was: Readonly<Props>, _state: unknown, places: Places | null) {
    const frame = this.props.frame.current;
    if (!places || !frame || !this.gone.current) return this.run?.finish();
    this.run ??= new TimerMotionRun(this.gone.current);
    this.run.play(frame, places, was.shows === this.props.shows);
  }

  componentWillUnmount() {
    this.run?.finish();
    this.run = null;
  }

  render() {
    return <div ref={this.gone} aria-hidden inert className="td-gone" />;
  }
}
