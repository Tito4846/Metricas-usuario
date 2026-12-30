import { Component, ElementRef, inject } from '@angular/core';

/**
 * Los textos de ayuda (`title`) con el estilo de la app en lugar del cartel del navegador.
 * Mientras se muestra uno, se le saca el `title` al elemento para que no salgan los dos.
 */
@Component({
  selector: 'app-ayuda',
  template: '',
  host: {
    class: 'ayuda',
    popover: 'manual',
    role: 'tooltip',
    '(document:mouseover)': 'entrar($event.target, 350)',
    '(document:focusin)': 'enfocar($event.target)',
    '(document:focusout)': 'salir()',
    '(document:pointerdown)': 'ocultar()',
    '(document:keydown.escape)': 'ocultar()',
    '(document:wheel)': 'ocultar()',
    '(document:mouseleave)': 'salir()',
  },
})
export class Ayuda {
  private readonly globo = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private de: HTMLElement | null = null;
  private titulo = '';
  private espera?: ReturnType<typeof setTimeout>;

  protected enfocar(en: EventTarget | null) {
    if (en instanceof HTMLElement && en.matches(':focus-visible')) this.entrar(en, 0);
  }

  protected entrar(en: EventTarget | null, demora: number) {
    if (!(en instanceof Element) || this.de?.contains(en)) return;
    this.salir();
    const el = en.closest<HTMLElement>('[title]');
    if (!el?.title) return;
    this.de = el;
    this.titulo = el.title;
    el.removeAttribute('title');
    el.setAttribute('aria-description', this.titulo);
    // Si ya se lee entero en pantalla, repetirlo no ayuda.
    if (el.textContent?.trim() === this.titulo.trim() && el.scrollWidth <= el.clientWidth) return;
    this.espera = setTimeout(() => this.mostrar(el), demora);
  }

  protected ocultar() {
    clearTimeout(this.espera);
    if (this.globo.matches(':popover-open')) this.globo.hidePopover();
  }

  protected salir() {
    this.ocultar();
    if (!this.de) return;
    if (!this.de.title) this.de.title = this.titulo;
    this.de.removeAttribute('aria-description');
    this.de = null;
  }

  private mostrar(el: HTMLElement) {
    if (!el.isConnected) return;
    this.globo.textContent = this.titulo;
    this.globo.showPopover();
    // Debajo del elemento o, si no entra, arriba; siempre dentro de la ventana.
    const r = el.getBoundingClientRect();
    const g = this.globo.getBoundingClientRect();
    const escala = g.width / this.globo.offsetWidth || 1;
    const x = Math.max(8, Math.min(r.left + r.width / 2 - g.width / 2, innerWidth - g.width - 8));
    const y = r.bottom + 8 + g.height > innerHeight ? Math.max(8, r.top - g.height - 8) : r.bottom + 8;
    this.globo.style.left = `${x / escala}px`;
    this.globo.style.top = `${y / escala}px`;
  }
}
