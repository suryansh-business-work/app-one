import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { definition, LEGAL, lease, member, signedNda } from './fixtures.ts';
import { initialsOf, MAX_BYTES, SignDialog } from './SignDialog.tsx';

const upload = vi.hoisted(() => vi.fn());
vi.mock('@dashapp/platform-ui', async (original) => ({ ...(await original<object>()), uploadFile: upload }));

const png = (size = 10) => new File([new Uint8Array(size)], 'sig.png', { type: 'image/png' });
const open = (onSigned = vi.fn()) => {
  renderPage(<SignDialog module="contracts" record={lease} onClose={() => {}} onSigned={onSigned} />, { definition, session: member });
  return onSigned;
};

describe('SignDialog', () => {
  beforeEach(() => upload.mockReset());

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

  it('uploads the signature to the record and signs', async () => {
    upload.mockResolvedValue({ id: 'f1', name: 'sig.png', mime: 'image/png', size: 10 });
    const api = mockApi({ [`POST ${LEGAL}/sign/contracts/c1`]: signedNda });
    const onSigned = open();
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('Designation'), 'Counsel');
    await userEvent.click(within(dialog).getByRole('tab', { name: 'Upload' }));
    fireEvent.change(within(dialog).getByLabelText('Signature image'), { target: { files: [png()] } });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Sign' }));
    await waitFor(() => expect(onSigned).toHaveBeenCalledWith(signedNda));
    expect(upload.mock.calls[0]?.[0]).toBe('acme');
    expect(upload.mock.calls[0]?.[2]).toEqual({ module: 'contracts', field: 'signatures' });
    expect(api.to(`POST ${LEGAL}/sign/contracts/c1`)[0]?.body).toEqual({
      fullName: 'Asha Rao', designation: 'Counsel', initials: 'AR', method: 'upload', signature: { id: 'f1' },
    });
  });

  it('shows the server’s refusal and stays open', async () => {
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
    expect(await within(dialog).findByText('Your browser could not make the signature image. Upload one instead.')).toBeInTheDocument();
    expect(upload).not.toHaveBeenCalled();
  });
});
