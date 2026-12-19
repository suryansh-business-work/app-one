import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { definition, LEGAL, lease, member, signedNda } from './fixtures.ts';
import { SignDialog } from './SignDialog.tsx';
import { MAX_BYTES } from './schemas.ts';
import { initialsOf } from './signature.tsx';
import { fakeCanvas, fakePictures, png } from './testkit.tsx';

const upload = vi.hoisted(() => vi.fn());
vi.mock('@dashapp/platform-ui', async (original) => ({ ...(await original<object>()), uploadFile: upload }));

const STANDING = `GET ${LEGAL}/contracts/c1/signing`;
const NO_IMAGE = 'Your browser could not make the signature image. Try another browser.';
const open = (onSigned = vi.fn()) => {
  renderPage(<SignDialog module="contracts" record={lease} onClose={() => {}} onSigned={onSigned} />, { definition, session: member });
  return onSigned;
};

describe('SignDialog', () => {
  beforeEach(() => {
    upload.mockReset();
    fakePictures();
  });

  it('makes initials from the name', () => {
    expect(initialsOf('Nisha  Rao')).toBe('NR');
    expect(initialsOf('')).toBe('');
  });

  it('needs every field and a signature; the date is the server’s', async () => {
    mockApi({});
    open();
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByLabelText('Signing date')).toBeDisabled();
    expect(within(dialog).getByText('Set by the server when you sign')).toBeInTheDocument();
    await userEvent.clear(within(dialog).getByLabelText('Full name'));
    await userEvent.type(within(dialog).getByLabelText('Initials'), 'ABCDEFGHIJKLM');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Sign' }));
    expect(await within(dialog).findByText('Full name is required')).toBeInTheDocument();
    expect(within(dialog).getByText('Designation is required')).toBeInTheDocument();
    expect(within(dialog).getByText('Initials are at most 12 characters')).toBeInTheDocument();
    expect(within(dialog).getByText('A signature is required')).toBeInTheDocument();
    expect(upload).not.toHaveBeenCalled();
  });

  it('refuses an upload that is not an image or too large', async () => {
    mockApi({});
    open();
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('Designation'), 'Counsel');
    await userEvent.click(within(dialog).getByRole('tab', { name: 'Upload' }));
    fireEvent.change(within(dialog).getByLabelText('Signature image'), { target: { files: [new File(['x'], 'sig.pdf', { type: 'application/pdf' })] } });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Sign' }));
    expect(await within(dialog).findByText('Upload a PNG, JPEG or WebP image')).toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText('Signature image'), { target: { files: [png(MAX_BYTES + 1)] } });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Sign' }));
    expect(await within(dialog).findByText('The signature image must be 5 MB or smaller')).toBeInTheDocument();
  });

  it('uploads the signature to the record, on white paper and no larger than it, and signs', async () => {
    const pen = fakeCanvas();
    upload.mockResolvedValue({ id: 'f1', name: 'sig.png', mime: 'image/png', size: 10 });
    const api = mockApi({ [`POST ${LEGAL}/sign/contracts/c1`]: signedNda });
    const onSigned = open();
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('Designation'), 'Counsel');
    await userEvent.click(within(dialog).getByRole('tab', { name: 'Upload' }));
    fireEvent.change(within(dialog).getByLabelText('Signature image'), { target: { files: [png()] } });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Sign' }));
    await waitFor(() => expect(onSigned).toHaveBeenCalledWith(signedNda));
    expect(pen.drawImage).toHaveBeenCalledWith({ width: 1040, height: 160 }, 0, 40, 520, 80);
    expect(upload.mock.calls[0]?.[0]).toBe('acme');
    expect(upload.mock.calls[0]?.[2]).toEqual({ module: 'contracts', field: 'signatures' });
    expect(api.to(`POST ${LEGAL}/sign/contracts/c1`)[0]?.body).toEqual({
      fullName: 'Asha Rao', designation: 'Counsel', initials: 'AR', method: 'upload', signature: { id: 'f1' },
    });
  });

  it('shows the server’s refusal and stays open', async () => {
    fakeCanvas();
    upload.mockResolvedValue({ id: 'f1', name: 'sig.png', mime: 'image/png', size: 10 });
    mockApi({ [`POST ${LEGAL}/sign/contracts/c1`]: { status: 409, body: { error: 'This contract is already signed.' } } });
    const onSigned = open();
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('Designation'), 'Counsel');
    await userEvent.click(within(dialog).getByRole('tab', { name: 'Upload' }));
    fireEvent.change(within(dialog).getByLabelText('Signature image'), { target: { files: [png()] } });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Sign' }));
    expect(await within(dialog).findByText('This contract is already signed.')).toBeInTheDocument();
    expect(onSigned).not.toHaveBeenCalled();
  });

  it('typing a signature needs a browser that can draw it', async () => {
    mockApi({});
    open();
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('Designation'), 'Counsel');
    await userEvent.click(within(dialog).getByRole('tab', { name: 'Type' }));
    await userEvent.type(within(dialog).getByLabelText('Type your signature'), 'Asha Rao');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Sign' }));
    expect(await within(dialog).findByText(NO_IMAGE)).toBeInTheDocument();
    expect(upload).not.toHaveBeenCalled();
  });

  describe('with a canvas', () => {
    const fill = (dialog: HTMLElement) => fireEvent.change(within(dialog).getByLabelText('Designation'), { target: { value: 'Counsel' } });

    it('signs with a drawn signature, scaled to the pad', async () => {
      const ctx = fakeCanvas();
      upload.mockResolvedValue({ id: 'f2', name: 'signature.png', mime: 'image/png', size: 3 });
      const api = mockApi({ [`POST ${LEGAL}/sign/contracts/c1`]: signedNda });
      const onSigned = open();
      const dialog = screen.getByRole('dialog');
      fill(dialog);
      const pad = within(dialog).getByLabelText('Draw your signature');
      fireEvent.pointerMove(pad, { clientX: 5, clientY: 5 });
      expect(ctx.lineTo).not.toHaveBeenCalled();
      vi.spyOn(pad, 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0, width: 260, height: 80 } as DOMRect);
      fireEvent.pointerDown(pad, { clientX: 26, clientY: 8 });
      expect(ctx.moveTo).toHaveBeenCalledWith(52, 16);
      fireEvent.pointerMove(pad, { clientX: 130, clientY: 40 });
      expect(ctx.lineTo).toHaveBeenCalledWith(260, 80);
      fireEvent.pointerUp(pad);
      fireEvent.pointerMove(pad, { clientX: 1, clientY: 1 });
      expect(ctx.lineTo).toHaveBeenCalledOnce();
      await userEvent.click(within(dialog).getByRole('button', { name: 'Sign' }));
      await waitFor(() => expect(onSigned).toHaveBeenCalledWith(signedNda));
      const file = upload.mock.calls[0]?.[1] as File;
      expect(file.name).toBe('signature.jpg');
      expect(file.type).toBe('image/jpeg');
      expect(api.to(`POST ${LEGAL}/sign/contracts/c1`)[0]?.body).toMatchObject({ method: 'draw', signature: { id: 'f2' } });
    });

    it('measures an unlaid-out pad at its own size, and Clear wipes the drawing', async () => {
      const ctx = fakeCanvas();
      mockApi({});
      open();
      const dialog = screen.getByRole('dialog');
      fill(dialog);
      const pad = within(dialog).getByLabelText('Draw your signature');
      fireEvent.pointerDown(pad, { clientX: 10, clientY: 20 });
      expect(ctx.moveTo).toHaveBeenCalledWith(10, 20);
      fireEvent.pointerMove(pad, { clientX: 11, clientY: 21 });
      fireEvent.pointerLeave(pad);
      await userEvent.click(within(dialog).getByRole('button', { name: 'Clear' }));
      expect(ctx.clearRect).toHaveBeenCalledWith(0, 0, 520, 160);
      await userEvent.click(within(dialog).getByRole('button', { name: 'Sign' }));
      expect(await within(dialog).findByText('A signature is required')).toBeInTheDocument();
      expect(upload).not.toHaveBeenCalled();
    });

    it('draws nothing where the browser has no canvas', async () => {
      mockApi({});
      open();
      const dialog = screen.getByRole('dialog');
      const pad = within(dialog).getByLabelText('Draw your signature');
      fireEvent.pointerDown(pad, { clientX: 10, clientY: 20 });
      fireEvent.pointerMove(pad, { clientX: 11, clientY: 21 });
      await userEvent.click(within(dialog).getByRole('button', { name: 'Clear' }));
      fill(dialog);
      await userEvent.click(within(dialog).getByRole('button', { name: 'Sign' }));
      expect(await within(dialog).findByText('A signature is required')).toBeInTheDocument();
    });

    it('signs with a typed signature drawn in a script face', async () => {
      const ctx = fakeCanvas();
      upload.mockResolvedValue({ id: 'f3', name: 'signature.png', mime: 'image/png', size: 3 });
      const api = mockApi({ [`POST ${LEGAL}/sign/contracts/c1`]: signedNda });
      const onSigned = open();
      const dialog = screen.getByRole('dialog');
      fill(dialog);
      await userEvent.click(within(dialog).getByRole('tab', { name: 'Type' }));
      fireEvent.change(within(dialog).getByLabelText('Type your signature'), { target: { value: '  Asha Rao ' } });
      await userEvent.click(within(dialog).getByRole('button', { name: 'Sign' }));
      await waitFor(() => expect(onSigned).toHaveBeenCalledWith(signedNda));
      expect(ctx.fillText).toHaveBeenCalledWith('Asha Rao', 16, 80, 488);
      expect(api.to(`POST ${LEGAL}/sign/contracts/c1`)[0]?.body).toMatchObject({ method: 'type', signature: { id: 'f3' } });
    });

    it('a typed signature needs text, and fails when the browser makes no image', async () => {
      fakeCanvas(null);
      mockApi({});
      open();
      const dialog = screen.getByRole('dialog');
      fill(dialog);
      await userEvent.click(within(dialog).getByRole('tab', { name: 'Type' }));
      const typed = within(dialog).getByLabelText('Type your signature');
      expect(typed).toHaveAttribute('placeholder', 'Asha Rao');
      fireEvent.change(within(dialog).getByLabelText('Full name'), { target: { value: '' } });
      expect(typed).toHaveAttribute('placeholder', 'Your name');
      fireEvent.change(within(dialog).getByLabelText('Full name'), { target: { value: 'Asha Rao' } });
      fireEvent.change(typed, { target: { value: '   ' } });
      await userEvent.click(within(dialog).getByRole('button', { name: 'Sign' }));
      expect(await within(dialog).findByText('A signature is required')).toBeInTheDocument();
      fireEvent.change(typed, { target: { value: 'Asha' } });
      await userEvent.click(within(dialog).getByRole('button', { name: 'Sign' }));
      expect(await within(dialog).findByText(NO_IMAGE)).toBeInTheDocument();
      expect(upload).not.toHaveBeenCalled();
    });

    it('says when a chosen picture cannot be read', async () => {
      fakeCanvas();
      fakePictures(null);
      mockApi({});
      open();
      const dialog = screen.getByRole('dialog');
      fill(dialog);
      await userEvent.click(within(dialog).getByRole('tab', { name: 'Upload' }));
      fireEvent.change(within(dialog).getByLabelText('Signature image'), { target: { files: [png()] } });
      await userEvent.click(within(dialog).getByRole('button', { name: 'Sign' }));
      expect(await within(dialog).findByText('This image could not be read. Choose another one.')).toBeInTheDocument();
    });
  });

  it('an upload needs a chosen image; switching tabs clears the complaint', async () => {
    mockApi({});
    renderPage(<SignDialog module="documents" record={signedNda} onClose={() => {}} onSigned={vi.fn()} />, { definition, session: member });
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Once everyone has signed, the document is locked and can no longer be edited.')).toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText('Designation'), { target: { value: 'Counsel' } });
    await userEvent.click(within(dialog).getByRole('tab', { name: 'Upload' }));
    const input = within(dialog).getByLabelText('Signature image');
    fireEvent.change(input, { target: { files: [] } });
    expect(within(dialog).getByText('PNG, JPEG or WebP, at most 5 MB.')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Sign' }));
    expect(await within(dialog).findByText('A signature is required')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('tab', { name: 'Draw' }));
    expect(within(dialog).queryByText('A signature is required')).not.toBeInTheDocument();
  });

  it('shows the chosen picture, and offers only the ways the organization allows', async () => {
    mockApi({ [STANDING]: { signatories: [], requests: [], signed: false, fingerprint: 'f', methods: ['type', 'upload'], expiryDays: 30 } });
    open();
    const dialog = screen.getByRole('dialog');
    await waitFor(() => expect(within(dialog).queryByRole('tab', { name: 'Draw' })).not.toBeInTheDocument());
    expect(within(dialog).getByRole('link', { name: 'Read it as a PDF before you sign' })).toHaveAttribute('href', `${LEGAL}/contracts/c1/pdf`);
    expect(within(dialog).getByLabelText('Type your signature')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('tab', { name: 'Upload' }));
    fireEvent.change(within(dialog).getByLabelText('Signature image'), { target: { files: [new File(['x'], 'wrong.png', { type: 'image/png' })] } });
    fireEvent.change(within(dialog).getByLabelText('Signature image'), { target: { files: [png()] } });
    expect(await within(dialog).findByAltText('Your signature')).toHaveAttribute('src', expect.stringMatching(/^data:image\/png;base64,/));
    expect(within(dialog).getByText('sig.png')).toBeInTheDocument();
  });

  it('falls back to drawing when no way is allowed', async () => {
    mockApi({ [STANDING]: { signatories: [], requests: [], signed: false, fingerprint: 'f', methods: [], expiryDays: 30 } });
    open();
    await waitFor(() => expect(screen.queryByRole('tab')).not.toBeInTheDocument());
    expect(screen.getByLabelText('Draw your signature')).toBeInTheDocument();
  });
});
