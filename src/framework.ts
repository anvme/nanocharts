// Entry of the builds for one framework: the charts with their styles inside.
import { useStyles } from './shared';

/** Filled in by tsdown.config.ts. */
declare const __STYLES__: string;

useStyles(__STYLES__);

export * from './index';
