/*!
 * Copyright 2026 WPPConnect Team
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

import { WPPError } from './errors';

export const SCHEDULED_MESSAGE_VIEW_MODE = 'SCHEDULED_MESSAGE';

export interface ScheduledMessageFields {
  isScheduledMsg: true;
  scheduledTimestampS: number;
  viewMode: typeof SCHEDULED_MESSAGE_VIEW_MODE;
}

/**
 * Convert a `scheduledTimestamp` option (a `Date` or Unix seconds) to the
 * whole Unix seconds used by WhatsApp's `scheduledTimestampS` message field.
 * Returns 0 for an invalid value.
 */
export function toScheduledTimestampSeconds(value: Date | number): number {
  const isDate =
    value instanceof Date ||
    Object.prototype.toString.call(value) === '[object Date]';
  const seconds = isDate
    ? Math.floor((value as Date).getTime() / 1000)
    : Math.floor(Number(value));

  return Number.isSafeInteger(seconds) && seconds > 0 ? seconds : 0;
}

/**
 * Validate a `scheduledTimestamp` option and return the Unix seconds.
 */
export function resolveScheduledTimestamp(
  value: Date | number,
  nowSeconds: number = Math.floor(Date.now() / 1000)
): number {
  const scheduledTimestampS = toScheduledTimestampSeconds(value);

  if (!scheduledTimestampS) {
    throw new WPPError(
      'invalid_scheduled_timestamp',
      'scheduledTimestamp must be a Date or a time in unix seconds',
      { scheduledTimestamp: value }
    );
  }

  if (scheduledTimestampS <= nowSeconds) {
    throw new WPPError(
      'scheduled_timestamp_not_in_future',
      'A message can only be scheduled for a time in the future',
      { scheduledTimestamp: value }
    );
  }

  return scheduledTimestampS;
}

/**
 * Build the native message props that make WhatsApp Web schedule a message
 * instead of sending it immediately.
 */
export function getScheduledMessageFields(
  value: Date | number
): ScheduledMessageFields {
  return {
    isScheduledMsg: true,
    scheduledTimestampS: resolveScheduledTimestamp(value),
    viewMode: SCHEDULED_MESSAGE_VIEW_MODE,
  };
}
