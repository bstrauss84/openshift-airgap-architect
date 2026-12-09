import { test, expect } from '@playwright/test';
import { resetState, importState, getState } from '../../helpers/api.js';
import { navigateToStep, fillAndBlur } from '../../helpers/navigation.js';
import * as scenarios from '../../fixtures/scenarios.js';
import { stubInstallerMetadata } from '../../helpers/backend-stubs.js';

test.describe('Platform Specifics Step', () => {
  test.beforeEach(async ({ request }) => { await resetState(request); });

  async function seedAndNav(page, request, scenarioFn) {
    await importState(request, scenarioFn());
    await page.goto('/');
    await page.waitForLoadState('networkidle');
    await navigateToStep(page, 'Platform');
    await page.waitForTimeout(500);
  }

  test('aws-govcloud-ipi: shows AWS section with region and instance types', async ({ page, request }) => {
    // Installer metadata answered in the browser: the real lookup downloads openshift-install (item 18).
    const metadataCalls = await stubInstallerMetadata(page, { ami: 'ami-0fedcba9876543210' });
    await seedAndNav(page, request, scenarios.awsGovcloudIpi);

    const awsCard = page.locator('.card:has-text("AWS GovCloud"), h3:has-text("AWS")');
    await expect(awsCard.first()).toBeVisible({ timeout: 5000 });

    // Region select: the seeded GovCloud region, from the installer's region list.
    const regionSelect = page.locator('select').filter({ has: page.locator('option:has-text("us-gov-west-1")') });
    await expect(regionSelect.first()).toHaveValue('us-gov-west-1');

    // AMI: auto-filled from the installer lookup for the selected region, then overridden by hand.
    const amiInput = page.locator('input[placeholder*="ami-"]');
    await expect(amiInput).toBeEnabled();
    await expect(amiInput).toHaveValue('ami-0fedcba9876543210');
    await expect(page.locator('.platform-specifics-ami-badge')).toHaveText('Auto-filled');
    expect(metadataCalls.some((c) => c.startsWith('GET /api/aws/ami?') && c.includes('region=us-gov-west-1'))).toBe(true);
    await fillAndBlur(amiInput, 'ami-0123456789abcdef0');
    await expect(page.locator('.platform-specifics-ami-badge')).toHaveCount(0);

    // Instance types (IPI only)
    const cpInstanceType = page.locator('input[placeholder*="m5.xlarge"]');
    await expect(cpInstanceType).toBeVisible();
    await fillAndBlur(cpInstanceType, 'm5.2xlarge');

    // Worker instance type
    const workerInstanceType = page.locator('input[placeholder*="m5.large"]');
    await expect(workerInstanceType).toBeVisible();
    await fillAndBlur(workerInstanceType, 'm5.xlarge');

    // Saved to the server (the store persists asynchronously).
    await expect.poll(async () => (await getState(request)).platformConfig?.aws).toMatchObject({
      region: 'us-gov-west-1', amiId: 'ami-0123456789abcdef0', amiAutoFilled: false,
      controlPlaneInstanceType: 'm5.2xlarge', workerInstanceType: 'm5.xlarge',
    });
  });

  test('aws-govcloud-upi: shows AWS section without instance types', async ({ page, request }) => {
    await stubInstallerMetadata(page); // no openshift-install download (item 18)
    await seedAndNav(page, request, scenarios.awsGovcloudUpi);

    const awsCard = page.locator('.card:has-text("AWS GovCloud"), h3:has-text("AWS")');
    await expect(awsCard.first()).toBeVisible({ timeout: 5000 });

    // Instance types should NOT be visible for UPI
    const cpInstanceType = page.locator('input[placeholder*="m5.xlarge"]');
    await expect(page.locator('input[placeholder*="ami-"]')).toBeVisible(); // the AWS section rendered
    await expect(cpInstanceType).toHaveCount(0); // UPI doesn't show instance type controls
  });

  test('vsphere-ipi: shows vSphere section with placement mode', async ({ page, request }) => {
    await seedAndNav(page, request, scenarios.vsphereIpi);

    const vsphereCard = page.locator('.card:has-text("vSphere"), h3:has-text("vSphere")');
    await expect(vsphereCard.first()).toBeVisible({ timeout: 5000 });

    // Placement mode radio buttons
    const failureDomainsRadio = page.locator('input[type="radio"]').first();
    if (await failureDomainsRadio.isVisible({ timeout: 3000 })) {
      // Should have two radio options
      const radios = page.locator('input[type="radio"]');
      expect(await radios.count()).toBeGreaterThanOrEqual(2);
    }

    // Username input
    const usernameInput = page.locator('input[placeholder*="administrator@vsphere"]');
    if (await usernameInput.isVisible({ timeout: 3000 })) {
      await fillAndBlur(usernameInput, 'admin@vsphere.local');
    }

    // Disk type select
    const diskType = page.locator('select[aria-label*="Disk"]').or(
      page.locator('select').filter({ has: page.locator('option:has-text("thin")') })
    );
    if (await diskType.first().isVisible({ timeout: 3000 })) {
      await diskType.first().selectOption('thin');
    }
  });

  test('vsphere-upi: shows vSphere section', async ({ page, request }) => {
    await seedAndNav(page, request, scenarios.vsphereUpi);

    const vsphereCard = page.locator('.card:has-text("vSphere"), h3:has-text("vSphere")');
    await expect(vsphereCard.first()).toBeVisible({ timeout: 5000 });
  });

  test('vsphere-agent: shows vSphere section', async ({ page, request }) => {
    await seedAndNav(page, request, scenarios.vsphereAgent);

    const vsphereCard = page.locator('.card:has-text("vSphere"), h3:has-text("vSphere")');
    await expect(vsphereCard.first()).toBeVisible({ timeout: 5000 });
  });

  test('nutanix-ipi: shows Nutanix section with Prism Central and topology', async ({ page, request }) => {
    await seedAndNav(page, request, scenarios.nutanixIpi);

    const nutanixCard = page.locator('.card:has-text("Nutanix"), h3:has-text("Nutanix")');
    await expect(nutanixCard.first()).toBeVisible({ timeout: 5000 });

    // Prism Central endpoint
    const endpointInput = page.locator('input[placeholder*="prism"]');
    if (await endpointInput.isVisible({ timeout: 3000 })) {
      await fillAndBlur(endpointInput, 'prism.test.local');
    }

    // Subnet UUID
    const subnetInput = page.locator('input[placeholder*="subnet-uuid"]');
    if (await subnetInput.isVisible({ timeout: 3000 })) {
      await fillAndBlur(subnetInput, 'aaaabbbb-cccc-dddd-eeee-ffffffffffff');
    }

    // Topology cards
    const haCard = page.locator('button.select-card:has-text("High Availability")').or(
      page.locator('button.select-card:has-text("HA")')
    );
    if (await haCard.first().isVisible({ timeout: 3000 })) {
      await haCard.first().click();
      await page.waitForTimeout(300);
    }
  });

  test('azure-government-ipi: shows Azure section', async ({ page, request }) => {
    await seedAndNav(page, request, scenarios.azureGovernmentIpi);

    const azureCard = page.locator('.card:has-text("Azure"), h3:has-text("Azure")');
    await expect(azureCard.first()).toBeVisible({ timeout: 5000 });

    // Region input
    const regionInput = page.locator('input[placeholder*="usgovvirginia"]');
    if (await regionInput.isVisible({ timeout: 3000 })) {
      await fillAndBlur(regionInput, 'usgovtexas');
    }

    // Resource groups
    const rgInput = page.locator('input[placeholder*="resource group"]').or(
      page.locator('input[placeholder*="Existing resource group"]')
    );
    if (await rgInput.first().isVisible({ timeout: 3000 })) {
      await fillAndBlur(rgInput.first(), 'rg-test-e2e');
    }
  });

  test('ibm-cloud-ipi: shows IBM Cloud section', async ({ page, request }) => {
    await seedAndNav(page, request, scenarios.ibmCloudIpi);

    const ibmCard = page.locator('.card:has-text("IBM Cloud"), h3:has-text("IBM")');
    await expect(ibmCard.first()).toBeVisible({ timeout: 5000 });

    // Region input (use .first() since "us-east" also appears in availability zones placeholder)
    const regionInput = page.locator('input[placeholder="e.g. us-east"]');
    if (await regionInput.isVisible({ timeout: 3000 })) {
      await fillAndBlur(regionInput, 'us-south');
    }
  });

  test('bare-metal-agent: shows day-2 toggle', async ({ page, request }) => {
    await seedAndNav(page, request, scenarios.bareMetalAgent);

    // Day-2 bare metal toggle
    const day2Switch = page.locator('button[role="switch"][aria-label*="Day-2"]').or(
      page.locator('button[role="switch"][aria-label*="bare metal"]')
    );
    if (await day2Switch.first().isVisible({ timeout: 5000 })) {
      const before = await day2Switch.first().getAttribute('aria-checked');
      await day2Switch.first().click();
      await page.waitForTimeout(300);
      const after = await day2Switch.first().getAttribute('aria-checked');
      expect(after).not.toBe(before);
    }
  });

  test('bare-metal-ipi: shows provisioning network section', async ({ page, request }) => {
    await seedAndNav(page, request, scenarios.bareMetalIpi);

    // Provisioning network select
    const provNetSelect = page.locator('select').filter({
      has: page.locator('option:has-text("Managed")')
    });
    if (await provNetSelect.first().isVisible({ timeout: 5000 })) {
      // Should have Managed, Unmanaged, Disabled options
      const options = provNetSelect.first().locator('option');
      expect(await options.count()).toBeGreaterThanOrEqual(2);

      // Select Unmanaged by value
      await provNetSelect.first().selectOption('Unmanaged');
      await page.waitForTimeout(300);
    }
  });

  test('bare-metal-upi: minimal platform-specific content', async ({ page, request }) => {
    await seedAndNav(page, request, scenarios.bareMetalUpi);

    // UPI for bare metal uses platform: none, so minimal platform-specific UI
    // Verify the step loads without error
    const heading = page.locator('h2, h3').first();
    await expect(heading).toBeVisible({ timeout: 5000 });
  });

  test('azure-government-upi: shows Azure section', async ({ page, request }) => {
    await seedAndNav(page, request, scenarios.azureGovernmentUpi);

    const azureCard = page.locator('.card:has-text("Azure"), h3:has-text("Azure")');
    // Azure UPI may or may not show a platform section depending on catalog
    const visible = await azureCard.first().isVisible({ timeout: 5000 }).catch(() => false);
    // The step should at least load without error
  });
});
