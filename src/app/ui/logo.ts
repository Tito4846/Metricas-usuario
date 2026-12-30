import { Component } from '@angular/core';

/** La marca: tres escalones, el segundo lleno hasta donde vas. */
@Component({
  selector: 'app-logo',
  host: { 'aria-hidden': 'true', style: 'display:inline-flex;flex:none;width:2.4rem;height:2.4rem' },
  template: `<svg viewBox="0 0 40 40" width="100%" height="100%"><g fill="currentColor"><rect x="3" y="25" width="10" height="12" rx="2.5" /><rect x="15" y="15" width="10" height="22" rx="2.5" /><rect x="27" y="3" width="10" height="34" rx="2.5" opacity=".38" /></g></svg>`,
})
export class Logo {}
