import { Component, OnInit, inject, signal } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { SupabaseService } from './core/supabase.service';

@Component({
  imports: [RouterOutlet],
  selector: 'app-root',
  styleUrl: './app.scss',
  templateUrl: './app.html',
})
export class App implements OnInit {
  protected readonly title = signal('rush-frontend');
  private sb = inject(SupabaseService).client;

  async ngOnInit() {
    const { data, error } = await this.sb.from('places').select('*');
    console.log('data:', data, 'error:', error);
  }
}