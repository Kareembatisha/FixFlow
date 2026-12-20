import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { API, envelope, errorEnvelope } from '../../../../testing/test-utils';
import { Attachment, AttachmentCategory } from '../../../core/models/work-order.model';
import { ToastService } from '../../../core/services/toast.service';
import { WorkOrderPhotos } from './work-order-photos';

const JOB_URL = `${API}/work-orders/w-1/attachments`;

const photo = (id: string, category: AttachmentCategory = 'before'): Attachment => ({
  id,
  workOrderId: 'w-1',
  originalName: `${id}.png`,
  mimeType: 'image/png',
  size: 1234,
  category,
  createdAt: '2030-01-01T11:00:00.000Z',
  uploadedBy: { id: 't-1', fullName: 'Omar Tech' },
});

const image = (name = 'x.png', type = 'image/png', size = 10) =>
  new File([new Uint8Array(size)], name, { type });

describe('WorkOrderPhotos', () => {
  let fixture: ComponentFixture<WorkOrderPhotos>;
  let el: HTMLElement;
  let ctrl: HttpTestingController;
  let toast: ToastService;
  let urlCounter: number;

  const $ = <T extends HTMLElement>(sel: string) => el.querySelector<T>(sel);
  const text = () => el.textContent ?? '';

  async function settle() {
    await fixture.whenStable();
    fixture.detectChanges();
  }

  /** Mounts the component and answers the list request; images are answered by `answerImages`. */
  async function mount(canUpload: boolean, photos: Attachment[] = []) {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    ctrl = TestBed.inject(HttpTestingController);
    toast = TestBed.inject(ToastService);
    fixture = TestBed.createComponent(WorkOrderPhotos);
    fixture.componentRef.setInput('workOrderId', 'w-1');
    fixture.componentRef.setInput('canUpload', canUpload);
    el = fixture.nativeElement;
    fixture.detectChanges();
    ctrl.expectOne(JOB_URL).flush(envelope(photos));
    await settle();
  }

  async function answerImages(...ids: string[]) {
    for (const id of ids) {
      const req = ctrl.expectOne(`${JOB_URL}/${id}/file`);
      expect(req.request.responseType).toBe('blob');
      req.flush(new Blob(['pixels'], { type: 'image/png' }));
    }
    await settle();
  }

  /** The browser fills input.files when the user picks a file; jsdom needs it set by hand. */
  async function choose(file: File) {
    const input = $<HTMLInputElement>('#photo-file')!;
    Object.defineProperty(input, 'files', {
      configurable: true,
      value: { 0: file, length: 1, item: (i: number) => (i === 0 ? file : null) },
    });
    input.dispatchEvent(new Event('change'));
    await settle();
  }

  const postRequest = () => ctrl.expectOne((r) => r.method === 'POST' && r.url === JOB_URL);

  beforeEach(() => {
    urlCounter = 0;
    URL.createObjectURL = vi.fn(() => `blob:fake-${++urlCounter}`);
    URL.revokeObjectURL = vi.fn();
  });

  afterEach(() => ctrl.verify());

  describe('the gallery (S7-2)', () => {
    it('says so when there are no photos', async () => {
      await mount(false);
      expect(text()).toContain('No photos yet.');
    });

    it('downloads every image with the token and shows it with its category', async () => {
      await mount(false, [photo('a-1', 'before'), photo('a-2', 'after')]);
      await answerImages('a-1', 'a-2');

      const images = Array.from(el.querySelectorAll<HTMLImageElement>('.thumb img'));
      expect(images.map((i) => i.getAttribute('src'))).toEqual(['blob:fake-1', 'blob:fake-2']);
      expect(images[0].alt).toBe('Before photo: a-1.png');
      expect(Array.from(el.querySelectorAll('.chip')).map((c) => c.textContent)).toEqual([
        'Before',
        'After',
      ]);
    });

    it('offers a retry when the list cannot be loaded', async () => {
      TestBed.configureTestingModule({
        providers: [provideHttpClient(), provideHttpClientTesting()],
      });
      ctrl = TestBed.inject(HttpTestingController);
      fixture = TestBed.createComponent(WorkOrderPhotos);
      fixture.componentRef.setInput('workOrderId', 'w-1');
      el = fixture.nativeElement;
      fixture.detectChanges();
      ctrl
        .expectOne(JOB_URL)
        .flush(errorEnvelope(500, 'Server down'), { status: 500, statusText: 'Server Error' });
      await settle();
      expect($('.alert-error')?.textContent).toContain('Something went wrong on our side');

      $<HTMLButtonElement>('.alert-error button')!.click();
      ctrl.expectOne(JOB_URL).flush(envelope([]));
      await settle();
      expect(text()).toContain('No photos yet.');
    });

    it('shows a placeholder when one image fails, and can try that image again', async () => {
      await mount(false, [photo('a-1')]);
      ctrl
        .expectOne(`${JOB_URL}/a-1/file`)
        .flush(new Blob(), { status: 500, statusText: 'Server Error' });
      await settle();
      expect($('.thumb-note')?.textContent).toContain("Couldn't load this photo");

      $<HTMLButtonElement>('.thumb-note button')!.click();
      await answerImages('a-1');
      expect($('.thumb img')).not.toBeNull();
      expect($('.thumb-note')).toBeNull();
    });

    it('opens a photo full size in a dialog and closes it again', async () => {
      await mount(false, [photo('a-1')]);
      await answerImages('a-1');

      $<HTMLButtonElement>('button.thumb')!.click();
      await settle();
      expect($('app-modal img.large')?.getAttribute('src')).toBe('blob:fake-1');
      expect($('app-modal')?.textContent).toContain('Omar Tech');

      $<HTMLButtonElement>('app-modal button.btn-outline')!.click();
      await settle();
      expect($('app-modal')).toBeNull();
    });

    it('releases the object URLs when the component goes away', async () => {
      await mount(false, [photo('a-1'), photo('a-2')]);
      await answerImages('a-1', 'a-2');

      fixture.destroy();
      expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:fake-1');
      expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:fake-2');
    });
  });

  describe('choosing a photo (S7-4)', () => {
    it('offers no upload form unless uploading is allowed', async () => {
      await mount(false);
      expect($('#photo-file')).toBeNull();
    });

    it('limits the picker to jpeg, png and webp', async () => {
      await mount(true);
      expect($('#photo-file')?.getAttribute('accept')).toBe('image/jpeg,image/png,image/webp');
    });

    it('shows a preview and the category choice, and sends nothing yet', async () => {
      await mount(true);
      await choose(image('leak.png'));

      expect($('.preview img')?.getAttribute('src')).toBe('blob:fake-1');
      expect($('.preview figcaption')?.textContent).toBe('leak.png');
      expect($('#photo-category')).not.toBeNull();
      expect($('.upload-actions .btn-primary')?.textContent).toContain('Upload photo');
    });

    it.each([
      ['a PDF', image('a.pdf', 'application/pdf'), /jpeg, png or webp/i],
      ['an empty file', image('empty.png', 'image/png', 0), /empty/i],
      ['a file over 5 MB', image('big.png', 'image/png', 5 * 1024 * 1024 + 1), /5 MB/],
    ])('refuses %s straight away, with no preview and no request', async (_name, file, message) => {
      await mount(true);
      await choose(file);

      expect($('#photo-error')?.textContent).toMatch(message);
      expect($('.preview')).toBeNull();
    });

    it('lets the user remove the chosen photo', async () => {
      await mount(true);
      await choose(image());
      $<HTMLButtonElement>('.upload-actions .btn-outline')!.click();
      await settle();

      expect($('.preview')).toBeNull();
      expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:fake-1');
    });
  });

  describe('uploading (S7-4)', () => {
    it('sends the file and category as multipart form data, then shows the new photo', async () => {
      await mount(true, [photo('a-1')]);
      await answerImages('a-1');
      await choose(image('after.png'));

      const select = $<HTMLSelectElement>('#photo-category')!;
      select.value = 'after';
      select.dispatchEvent(new Event('change'));
      $<HTMLButtonElement>('.upload-actions .btn-primary')!.click();

      const req = postRequest();
      expect(req.request.body).toBeInstanceOf(FormData);
      const body = req.request.body as FormData;
      expect((body.get('file') as File).name).toBe('after.png');
      expect(body.get('category')).toBe('after');
      // The browser must add the Content-Type itself (it carries the multipart boundary).
      expect(req.request.headers.has('Content-Type')).toBe(false);
      req.flush(envelope(photo('a-2', 'after'), 201));
      await answerImages('a-2');

      expect(el.querySelectorAll('.photo')).toHaveLength(2);
      expect($('.preview')).toBeNull();
      expect(toast.toasts()[0]).toMatchObject({ kind: 'success' });
      expect($('[role=status].visually-hidden')?.textContent).toContain('Photo added');
    });

    it('keeps the chosen photo and shows the backend message when the upload fails', async () => {
      await mount(true);
      await choose(image());
      $<HTMLButtonElement>('.upload-actions .btn-primary')!.click();
      postRequest().flush(
        errorEnvelope(400, 'Photos can only be added while the job is in progress'),
        { status: 400, statusText: 'Bad Request' },
      );
      await settle();

      expect($('.upload .alert-error')?.textContent).toContain('only be added while the job');
      expect($('.preview')).not.toBeNull();
      expect(toast.toasts()[0]).toMatchObject({ kind: 'error' });
    });
  });
});
