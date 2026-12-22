import { Transform } from 'class-transformer';

/** Trims string input before validation, so whitespace alone doesn't satisfy a minimum length. */
export const Trim = () => Transform(({ value }) => (typeof value === 'string' ? value.trim() : value));
