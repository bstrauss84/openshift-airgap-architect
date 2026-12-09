/**
 * OpenShift Airgap Architect - Platform-Specific Configuration Step
 *
 * Platform-specific settings by scenario: AWS GovCloud (region, AMI, instance types),
 * vSphere (vCenter, failure domains), Azure Government, Nutanix (Prism credentials),
 * Bare Metal Agent (boot artifacts). Catalog-driven field visibility and validation.
 *
 * @author Bill Strauss
 *
 * Developed with AI assistance from Claude (Anthropic) and Cursor AI.
 */
import React, { useState, useEffect, useCallback, useMemo } from "react";
import { useApp } from "../store.jsx";
import { getVersionLocked } from "../shared/versionHelpers.js";
import { getScenarioId, getParamMeta, getRequiredParamsForOutput, getCatalogForScenario } from "../catalogResolver.js";
import { getOpenShiftMinorFromState } from "../shared/openShiftMinor.js";
import { isParamVisibleForVersion, getFieldAnnotationInfo } from "../catalogFieldMeta.js";
import { SUPPORTED_MINORS } from "../shared/versionPolicy.js";
import { validateAwsRootVolumeThroughput } from "../validation.js";
import { formatMACAsYouType } from "../formatUtils.js";
import { validateBmcVerifyCA } from "../../../shared/bmcVerifyCA.js";
import {
  selectedProvisioningFamily,
  switchProvisioningFamily
} from "../../../shared/provisioningNetworkFamily.js";
import { isAgentSingleNodeTopology } from "../hostInventoryV2Helpers.js";
import { apiFetch } from "../api.js";
import OptionRow from "../components/OptionRow.jsx";
import CommaListInput from "../components/CommaListInput.jsx";
import Switch from "../components/Switch.jsx";
import Banner from "../components/Banner.jsx";
import Button from "../components/Button.jsx";
import CollapsibleSection from "../components/CollapsibleSection.jsx";
import FieldLabelWithInfo from "../components/FieldLabelWithInfo.jsx";
import { usePlatformSpecificsHints } from "../hints/platformSpecificsHints.js";

const AGENT_CONFIG = "agent-config.yaml";
const INSTALL_CONFIG = "install-config.yaml";

/** Archived AWS GovCloud regions when installer metadata is not yet available. */
const AWS_GOVCLOUD_ARCHIVED_REGIONS = ["us-gov-east-1", "us-gov-west-1"];

/** Allowed subnet roles for AWS GovCloud platform configurations. */
const AWS_SUBNET_ROLES_ALLOWED = ["ClusterNode", "BootstrapNode", "IngressControllerLB", "ControlPlaneExternalLB", "ControlPlaneInternalLB"];

/** Common AWS EC2 instance types for autocomplete suggestions. */
const AWS_INSTANCE_TYPES = [
  { value: "m5.large", label: "m5.large (General Purpose, 2 vCPU, 8 GB)" },
  { value: "m5.xlarge", label: "m5.xlarge (General Purpose, 4 vCPU, 16 GB)" },
  { value: "m5.2xlarge", label: "m5.2xlarge (General Purpose, 8 vCPU, 32 GB)" },
  { value: "m5.4xlarge", label: "m5.4xlarge (General Purpose, 16 vCPU, 64 GB)" },
  { value: "m6i.large", label: "m6i.large (General Purpose, 2 vCPU, 8 GB)" },
  { value: "m6i.xlarge", label: "m6i.xlarge (General Purpose, 4 vCPU, 16 GB)" },
  { value: "m6i.2xlarge", label: "m6i.2xlarge (General Purpose, 8 vCPU, 32 GB)" },
  { value: "m6i.4xlarge", label: "m6i.4xlarge (General Purpose, 16 vCPU, 64 GB)" },
  { value: "m6a.xlarge", label: "m6a.xlarge (General Purpose AMD, 4 vCPU, 16 GB)" },
  { value: "c5.large", label: "c5.large (Compute Optimized, 2 vCPU, 4 GB)" },
  { value: "c5.xlarge", label: "c5.xlarge (Compute Optimized, 4 vCPU, 8 GB)" },
  { value: "c5.2xlarge", label: "c5.2xlarge (Compute Optimized, 8 vCPU, 16 GB)" },
  { value: "c6i.xlarge", label: "c6i.xlarge (Compute Optimized, 4 vCPU, 8 GB)" },
  { value: "c6i.2xlarge", label: "c6i.2xlarge (Compute Optimized, 8 vCPU, 16 GB)" },
  { value: "r5.large", label: "r5.large (Memory Optimized, 2 vCPU, 16 GB)" },
  { value: "r5.xlarge", label: "r5.xlarge (Memory Optimized, 4 vCPU, 32 GB)" },
  { value: "r5.2xlarge", label: "r5.2xlarge (Memory Optimized, 8 vCPU, 64 GB)" },
  { value: "r6i.xlarge", label: "r6i.xlarge (Memory Optimized, 4 vCPU, 32 GB)" },
  { value: "r6i.2xlarge", label: "r6i.2xlarge (Memory Optimized, 8 vCPU, 64 GB)" },
  { value: "t3.medium", label: "t3.medium (Burstable, 2 vCPU, 4 GB - not for prod)" },
  { value: "t3.large", label: "t3.large (Burstable, 2 vCPU, 8 GB - not for prod)" },
  { value: "t3.xlarge", label: "t3.xlarge (Burstable, 4 vCPU, 16 GB - not for prod)" },
  { value: "m5n.xlarge", label: "m5n.xlarge (Network Optimized, 4 vCPU, 16 GB)" },
  { value: "c5n.xlarge", label: "c5n.xlarge (Network Optimized, 4 vCPU, 10.5 GB)" },
];

const hasParam = (catalogParams, path, outputFile) =>
  catalogParams.some((p) => p.path === path && p.outputFile === outputFile);

export default function PlatformSpecificsStep({ highlightErrors, fieldErrors = {} }) {
  const { state, updateState } = useApp();
  // Field help prose is a lazily loaded chunk (U5d-0); an empty table until it is resident.
  const hints = usePlatformSpecificsHints();
  const scenarioId = getScenarioId(state);
  const inventory = state.hostInventory || {};
  const platformConfig = state.platformConfig || {};
  const platform = state.blueprint?.platform;
  const method = state.methodology?.method;
  const selectedVersion = state.version?.selectedVersion || state.release?.patchVersion || "";
  const arch = state.blueprint?.arch || "x86_64";
  const versionConfirmed = getVersionLocked(state);
  // No baseline substitution: this used to read `|| "4.20"`, which silently
  // presented 4.20 parameter metadata for a run whose minor was not known. With
  // no selected minor there is no catalog to read, so the parameter set is
  // empty — see catalogPaths.getCatalogForScenario, which now refuses a missing
  // minor outright rather than defaulting.
  const selectedMinor = getOpenShiftMinorFromState(state);
  const catalogParams = (selectedMinor ? getCatalogForScenario(scenarioId, selectedMinor) : null) || [];
  const isCatalogFieldVisible = (path, outputFile) => {
    const param = catalogParams.find(
      (entry) => entry.path === path && entry.outputFile === outputFile
    );
    return isParamVisibleForVersion(param, selectedMinor);
  };
  const needsReview = Boolean(state.reviewFlags?.["platform-specifics"]);
  const showFieldErrors = highlightErrors;
  const [touchedFields, setTouchedFields] = useState({});
  const markTouched = useCallback((fieldName) => {
    setTouchedFields(prev => prev[fieldName] ? prev : { ...prev, [fieldName]: true });
  }, []);
  const fieldErrorVisible = useCallback((fieldName) => {
    return (showFieldErrors || Boolean(touchedFields[fieldName])) && Boolean(fieldErrors[fieldName]);
  }, [showFieldErrors, touchedFields, fieldErrors]);
  const baselineMinor = SUPPORTED_MINORS[0];
  const fieldAnnotation = (path, outputFile) =>
    getFieldAnnotationInfo(path, outputFile, catalogParams, selectedMinor, baselineMinor);
  /**
   * Historical provenance for hint copy: the minor the field was actually
   * introduced in, which is NOT the same as the currently locked target. Falls
   * back to the locked minor only when the catalog records no introduction.
   */
  const fieldIntroducedIn = (path, outputFile) =>
    fieldAnnotation(path, outputFile).introducedInMinor || selectedMinor;
  const showAwsGovcloudSection = catalogParams.some(
    (p) => p.path === "platform.aws.region" && p.outputFile === INSTALL_CONFIG
  );

  const [awsRegions, setAwsRegions] = useState([]);
  const [amiLookup, setAmiLookup] = useState({ loading: false, error: "", key: "" });
  const [showVspherePassword, setShowVspherePassword] = useState(false);
  const [showNutanixPassword, setShowNutanixPassword] = useState(false);

  // Local state for text inputs (onBlur pattern) - AWS
  const [localAwsAmiId, setLocalAwsAmiId] = useState(platformConfig.aws?.amiId || "");
  const [localAwsHostedZone, setLocalAwsHostedZone] = useState(platformConfig.aws?.hostedZone || "");
  const [localAwsHostedZoneRole, setLocalAwsHostedZoneRole] = useState(platformConfig.aws?.hostedZoneRole || "");
  const [localAwsControlPlaneInstanceType, setLocalAwsControlPlaneInstanceType] = useState(platformConfig.aws?.controlPlaneInstanceType || "");
  const [localAwsWorkerInstanceType, setLocalAwsWorkerInstanceType] = useState(platformConfig.aws?.workerInstanceType || "");
  const [localAwsRootVolumeSize, setLocalAwsRootVolumeSize] = useState(platformConfig.aws?.rootVolumeSize || "");
  const [localAwsRootVolumeType, setLocalAwsRootVolumeType] = useState(platformConfig.aws?.rootVolumeType || "");
  const [localAwsRootVolumeIops, setLocalAwsRootVolumeIops] = useState(platformConfig.aws?.rootVolumeIops || "");
  const [localAwsRootVolumeThroughput, setLocalAwsRootVolumeThroughput] = useState(platformConfig.aws?.rootVolumeThroughput || "");
  const [awsThroughputError, setAwsThroughputError] = useState("");
  const [localAwsRootVolumeKmsKeyArn, setLocalAwsRootVolumeKmsKeyArn] = useState(platformConfig.aws?.rootVolumeKmsKeyArn || "");

  // Local state for text inputs (onBlur pattern) - Azure
  const [localAzureRegion, setLocalAzureRegion] = useState(platformConfig.azure?.region || "");
  const [localAzureResourceGroupName, setLocalAzureResourceGroupName] = useState(platformConfig.azure?.resourceGroupName || "");
  const [localAzureBaseDomainResourceGroupName, setLocalAzureBaseDomainResourceGroupName] = useState(platformConfig.azure?.baseDomainResourceGroupName || "");
  const [localAzureVirtualNetwork, setLocalAzureVirtualNetwork] = useState(platformConfig.azure?.virtualNetwork || "");
  const [localAzureNetworkResourceGroupName, setLocalAzureNetworkResourceGroupName] = useState(platformConfig.azure?.networkResourceGroupName || "");
  const [localAzureControlPlaneSubnet, setLocalAzureControlPlaneSubnet] = useState(platformConfig.azure?.controlPlaneSubnet || "");

  // Local state for text inputs (onBlur pattern) - IBM Cloud
  const [localIbmRegion, setLocalIbmRegion] = useState(platformConfig.ibmcloud?.region || "");
  const [localIbmResourceGroupName, setLocalIbmResourceGroupName] = useState(platformConfig.ibmcloud?.resourceGroupName || "");
  const [localIbmType, setLocalIbmType] = useState(platformConfig.ibmcloud?.type || "");
  const [localIbmNetworkResourceGroupName, setLocalIbmNetworkResourceGroupName] = useState(platformConfig.ibmcloud?.networkResourceGroupName || "");
  const [localIbmVpcName, setLocalIbmVpcName] = useState(platformConfig.ibmcloud?.vpcName || "");
  const [localIbmControlPlaneSubnets, setLocalIbmControlPlaneSubnets] = useState(platformConfig.ibmcloud?.controlPlaneSubnets || "");
  const [localIbmComputeSubnets, setLocalIbmComputeSubnets] = useState(platformConfig.ibmcloud?.computeSubnets || "");
  const [localIbmDedicatedHostsProfile, setLocalIbmDedicatedHostsProfile] = useState(platformConfig.ibmcloud?.dedicatedHostsProfile || "");
  const [localIbmDedicatedHostsName, setLocalIbmDedicatedHostsName] = useState(platformConfig.ibmcloud?.dedicatedHostsName || "");
  const [localIbmServiceEndpoints, setLocalIbmServiceEndpoints] = useState(platformConfig.ibmcloud?.serviceEndpoints || "");
  const [localIbmDefaultMachineBootVolumeEncryptionKey, setLocalIbmDefaultMachineBootVolumeEncryptionKey] = useState(platformConfig.ibmcloud?.defaultMachineBootVolumeEncryptionKey || "");
  const [localIbmControlPlaneBootVolumeEncryptionKey, setLocalIbmControlPlaneBootVolumeEncryptionKey] = useState(platformConfig.ibmcloud?.controlPlaneBootVolumeEncryptionKey || "");
  const [localIbmComputeBootVolumeEncryptionKey, setLocalIbmComputeBootVolumeEncryptionKey] = useState(platformConfig.ibmcloud?.computeBootVolumeEncryptionKey || "");

  // Local state for text inputs (onBlur pattern) - Nutanix
  const [localNutanixEndpoint, setLocalNutanixEndpoint] = useState(platformConfig.nutanix?.endpoint || "");
  const [localNutanixPort, setLocalNutanixPort] = useState(platformConfig.nutanix?.port || "");
  const [localNutanixUsername, setLocalNutanixUsername] = useState(platformConfig.nutanix?.username || "");
  const [localNutanixPassword, setLocalNutanixPassword] = useState(platformConfig.nutanix?.password || "");
  const [localNutanixSubnet, setLocalNutanixSubnet] = useState(platformConfig.nutanix?.subnet || "");
  const [localNutanixCluster, setLocalNutanixCluster] = useState(platformConfig.nutanix?.cluster || "");
  const [localNutanixStorageContainer, setLocalNutanixStorageContainer] = useState(platformConfig.nutanix?.storageContainer || "");

  // Auto-select touched state for fields with default values
  const [nutanixPortTouched, setNutanixPortTouched] = useState(false);

  // Local state for text inputs (onBlur pattern) - vSphere
  const [localVsphereVcenter, setLocalVsphereVcenter] = useState(platformConfig.vsphere?.vcenter || "");
  const [localVsphereUsername, setLocalVsphereUsername] = useState(platformConfig.vsphere?.username || "");
  const [localVspherePassword, setLocalVspherePassword] = useState(platformConfig.vsphere?.password || "");
  const [localVsphereDatacenter, setLocalVsphereDatacenter] = useState(platformConfig.vsphere?.datacenter || "");
  const [localVsphereDefaultDatastore, setLocalVsphereDefaultDatastore] = useState(platformConfig.vsphere?.defaultDatastore || "");
  const [localVsphereFolder, setLocalVsphereFolder] = useState(platformConfig.vsphere?.folder || "");
  const [localVsphereResourcePool, setLocalVsphereResourcePool] = useState(platformConfig.vsphere?.resourcePool || "");
  const [localVsphereCluster, setLocalVsphereCluster] = useState(platformConfig.vsphere?.cluster || "");

  // Local state for text inputs (onBlur pattern) - Bare Metal Provisioning Network
  const [localProvisioningNetworkCIDR, setLocalProvisioningNetworkCIDR] = useState(inventory.provisioningNetworkCIDR || "");
  const [localProvisioningNetworkInterface, setLocalProvisioningNetworkInterface] = useState(inventory.provisioningNetworkInterface || "");
  const [localProvisioningDHCPRange, setLocalProvisioningDHCPRange] = useState(inventory.provisioningDHCPRange || "");
  const [localClusterProvisioningIP, setLocalClusterProvisioningIP] = useState(inventory.clusterProvisioningIP || "");
  const [localProvisioningMACAddress, setLocalProvisioningMACAddress] = useState(inventory.provisioningMACAddress || "");
  const [localProvisioningNetworkGateway, setLocalProvisioningNetworkGateway] = useState(inventory.provisioningNetworkGateway || "");

  // Local state for BMC Verify CA
  const [localBmcVerifyCA, setLocalBmcVerifyCA] = useState(inventory.bmcVerifyCA || "");
  const [bmcVerifyCAError, setBmcVerifyCAError] = useState("");

  // Local state for text inputs (onBlur pattern) - Agent Options
  const [localBootArtifactsBaseURL, setLocalBootArtifactsBaseURL] = useState(inventory.bootArtifactsBaseURL || "");
  const [localAdditionalEnabledCapabilities, setLocalAdditionalEnabledCapabilities] = useState(
    Array.isArray(platformConfig.additionalEnabledCapabilities) ? platformConfig.additionalEnabledCapabilities.join(", ") : ""
  );

  const showAwsAmiLookup =
    showAwsGovcloudSection &&
    Boolean(versionConfirmed) &&
    Boolean(selectedVersion) &&
    Boolean(arch);

  useEffect(() => {
    if (!showAwsAmiLookup) {
      setAwsRegions([]);
      return;
    }
    apiFetch(
      `/api/aws/regions?version=${encodeURIComponent(selectedVersion)}&arch=${encodeURIComponent(arch)}`
    )
      .then((data) => {
        const allRegions = data.regions || [];
        const isGovCloud = scenarioId === "aws-govcloud-ipi" || scenarioId === "aws-govcloud-upi";
        setAwsRegions(isGovCloud ? allRegions.filter(r => r.startsWith("us-gov-")) : allRegions);
      })
      .catch(() => setAwsRegions([]));
  }, [showAwsAmiLookup, selectedVersion, arch, scenarioId]);

  // Sync local state when store values change (for imports/loads) - AWS
  useEffect(() => { setLocalAwsAmiId(platformConfig.aws?.amiId || ""); }, [platformConfig.aws?.amiId]);
  useEffect(() => { setLocalAwsHostedZone(platformConfig.aws?.hostedZone || ""); }, [platformConfig.aws?.hostedZone]);
  useEffect(() => { setLocalAwsHostedZoneRole(platformConfig.aws?.hostedZoneRole || ""); }, [platformConfig.aws?.hostedZoneRole]);
  useEffect(() => { setLocalAwsControlPlaneInstanceType(platformConfig.aws?.controlPlaneInstanceType || ""); }, [platformConfig.aws?.controlPlaneInstanceType]);
  useEffect(() => { setLocalAwsWorkerInstanceType(platformConfig.aws?.workerInstanceType || ""); }, [platformConfig.aws?.workerInstanceType]);
  useEffect(() => { setLocalAwsRootVolumeSize(platformConfig.aws?.rootVolumeSize || ""); }, [platformConfig.aws?.rootVolumeSize]);
  useEffect(() => { setLocalAwsRootVolumeType(platformConfig.aws?.rootVolumeType || ""); }, [platformConfig.aws?.rootVolumeType]);
  useEffect(() => { setLocalAwsRootVolumeIops(platformConfig.aws?.rootVolumeIops || ""); }, [platformConfig.aws?.rootVolumeIops]);
  useEffect(() => { setLocalAwsRootVolumeThroughput(platformConfig.aws?.rootVolumeThroughput || ""); }, [platformConfig.aws?.rootVolumeThroughput]);
  useEffect(() => { setLocalAwsRootVolumeKmsKeyArn(platformConfig.aws?.rootVolumeKmsKeyArn || ""); }, [platformConfig.aws?.rootVolumeKmsKeyArn]);
  useEffect(() => {
    if (localAwsRootVolumeThroughput === "" || localAwsRootVolumeThroughput == null) return;
    const result = validateAwsRootVolumeThroughput(localAwsRootVolumeThroughput, (platformConfig.aws?.rootVolumeType || "").trim() || undefined);
    setAwsThroughputError(result.valid ? "" : result.error);
  }, [platformConfig.aws?.rootVolumeType]);

  /**
   * Commit an AWS root-volume throughput edit to canonical state.
   *
   * Called on every change so the live YAML preview stays in step with the
   * input, and again on blur. `surfaceError` is false while typing: a partially
   * entered number ("1" on the way to "125") must not flash a range error
   * before the field has been left.
   */
  const commitAwsRootVolumeThroughput = (raw, { surfaceError }) => {
    if (raw === "" || raw == null) {
      setAwsThroughputError("");
      updateAws({ rootVolumeThroughput: undefined });
      return;
    }
    const result = validateAwsRootVolumeThroughput(
      raw,
      (platformConfig.aws?.rootVolumeType || "").trim() || undefined
    );
    if (!result.valid) {
      if (surfaceError) setAwsThroughputError(result.error);
      return;
    }
    setAwsThroughputError("");
    updateAws({ rootVolumeThroughput: Number(raw) });
  };

  // Sync local state when store values change (for imports/loads) - Azure
  useEffect(() => { setLocalAzureRegion(platformConfig.azure?.region || ""); }, [platformConfig.azure?.region]);
  useEffect(() => { setLocalAzureResourceGroupName(platformConfig.azure?.resourceGroupName || ""); }, [platformConfig.azure?.resourceGroupName]);
  useEffect(() => { setLocalAzureBaseDomainResourceGroupName(platformConfig.azure?.baseDomainResourceGroupName || ""); }, [platformConfig.azure?.baseDomainResourceGroupName]);
  useEffect(() => { setLocalAzureVirtualNetwork(platformConfig.azure?.virtualNetwork || ""); }, [platformConfig.azure?.virtualNetwork]);
  useEffect(() => { setLocalAzureNetworkResourceGroupName(platformConfig.azure?.networkResourceGroupName || ""); }, [platformConfig.azure?.networkResourceGroupName]);
  useEffect(() => { setLocalAzureControlPlaneSubnet(platformConfig.azure?.controlPlaneSubnet || ""); }, [platformConfig.azure?.controlPlaneSubnet]);

  // Sync local state when store values change (for imports/loads) - IBM Cloud
  useEffect(() => { setLocalIbmRegion(platformConfig.ibmcloud?.region || ""); }, [platformConfig.ibmcloud?.region]);
  useEffect(() => { setLocalIbmResourceGroupName(platformConfig.ibmcloud?.resourceGroupName || ""); }, [platformConfig.ibmcloud?.resourceGroupName]);
  useEffect(() => { setLocalIbmType(platformConfig.ibmcloud?.type || ""); }, [platformConfig.ibmcloud?.type]);
  useEffect(() => { setLocalIbmNetworkResourceGroupName(platformConfig.ibmcloud?.networkResourceGroupName || ""); }, [platformConfig.ibmcloud?.networkResourceGroupName]);
  useEffect(() => { setLocalIbmVpcName(platformConfig.ibmcloud?.vpcName || ""); }, [platformConfig.ibmcloud?.vpcName]);
  useEffect(() => { setLocalIbmControlPlaneSubnets(platformConfig.ibmcloud?.controlPlaneSubnets || ""); }, [platformConfig.ibmcloud?.controlPlaneSubnets]);
  useEffect(() => { setLocalIbmComputeSubnets(platformConfig.ibmcloud?.computeSubnets || ""); }, [platformConfig.ibmcloud?.computeSubnets]);
  useEffect(() => { setLocalIbmDedicatedHostsProfile(platformConfig.ibmcloud?.dedicatedHostsProfile || ""); }, [platformConfig.ibmcloud?.dedicatedHostsProfile]);
  useEffect(() => { setLocalIbmDedicatedHostsName(platformConfig.ibmcloud?.dedicatedHostsName || ""); }, [platformConfig.ibmcloud?.dedicatedHostsName]);
  useEffect(() => { setLocalIbmServiceEndpoints(platformConfig.ibmcloud?.serviceEndpoints || ""); }, [platformConfig.ibmcloud?.serviceEndpoints]);
  useEffect(() => { setLocalIbmDefaultMachineBootVolumeEncryptionKey(platformConfig.ibmcloud?.defaultMachineBootVolumeEncryptionKey || ""); }, [platformConfig.ibmcloud?.defaultMachineBootVolumeEncryptionKey]);
  useEffect(() => { setLocalIbmControlPlaneBootVolumeEncryptionKey(platformConfig.ibmcloud?.controlPlaneBootVolumeEncryptionKey || ""); }, [platformConfig.ibmcloud?.controlPlaneBootVolumeEncryptionKey]);
  useEffect(() => { setLocalIbmComputeBootVolumeEncryptionKey(platformConfig.ibmcloud?.computeBootVolumeEncryptionKey || ""); }, [platformConfig.ibmcloud?.computeBootVolumeEncryptionKey]);

  // Sync local state when store values change (for imports/loads) - Nutanix
  useEffect(() => { setLocalNutanixEndpoint(platformConfig.nutanix?.endpoint || ""); }, [platformConfig.nutanix?.endpoint]);
  useEffect(() => {
    setLocalNutanixPort(platformConfig.nutanix?.port || "");
    setNutanixPortTouched(false); // Reset touched on external update
  }, [platformConfig.nutanix?.port]);
  useEffect(() => { setLocalNutanixUsername(platformConfig.nutanix?.username || ""); }, [platformConfig.nutanix?.username]);
  useEffect(() => { setLocalNutanixPassword(platformConfig.nutanix?.password || ""); }, [platformConfig.nutanix?.password]);
  useEffect(() => { setLocalNutanixSubnet(platformConfig.nutanix?.subnet || ""); }, [platformConfig.nutanix?.subnet]);
  useEffect(() => { setLocalNutanixCluster(platformConfig.nutanix?.cluster || ""); }, [platformConfig.nutanix?.cluster]);
  useEffect(() => { setLocalNutanixStorageContainer(platformConfig.nutanix?.storageContainer || ""); }, [platformConfig.nutanix?.storageContainer]);

  // Sync local state when store values change (for imports/loads) - vSphere
  useEffect(() => { setLocalVsphereVcenter(platformConfig.vsphere?.vcenter || ""); }, [platformConfig.vsphere?.vcenter]);
  useEffect(() => { setLocalVsphereUsername(platformConfig.vsphere?.username || ""); }, [platformConfig.vsphere?.username]);
  useEffect(() => { setLocalVspherePassword(platformConfig.vsphere?.password || ""); }, [platformConfig.vsphere?.password]);
  useEffect(() => { setLocalVsphereDatacenter(platformConfig.vsphere?.datacenter || ""); }, [platformConfig.vsphere?.datacenter]);
  useEffect(() => { setLocalVsphereDefaultDatastore(platformConfig.vsphere?.defaultDatastore || ""); }, [platformConfig.vsphere?.defaultDatastore]);
  useEffect(() => { setLocalVsphereFolder(platformConfig.vsphere?.folder || ""); }, [platformConfig.vsphere?.folder]);
  useEffect(() => { setLocalVsphereResourcePool(platformConfig.vsphere?.resourcePool || ""); }, [platformConfig.vsphere?.resourcePool]);
  useEffect(() => { setLocalVsphereCluster(platformConfig.vsphere?.cluster || ""); }, [platformConfig.vsphere?.cluster]);

  // Sync local state when store values change (for imports/loads) - Bare Metal Provisioning Network
  useEffect(() => { setLocalProvisioningNetworkCIDR(inventory.provisioningNetworkCIDR || ""); }, [inventory.provisioningNetworkCIDR]);
  useEffect(() => { setLocalProvisioningNetworkInterface(inventory.provisioningNetworkInterface || ""); }, [inventory.provisioningNetworkInterface]);
  useEffect(() => { setLocalProvisioningDHCPRange(inventory.provisioningDHCPRange || ""); }, [inventory.provisioningDHCPRange]);
  useEffect(() => { setLocalClusterProvisioningIP(inventory.clusterProvisioningIP || ""); }, [inventory.clusterProvisioningIP]);
  useEffect(() => { setLocalProvisioningMACAddress(inventory.provisioningMACAddress || ""); }, [inventory.provisioningMACAddress]);
  useEffect(() => { setLocalProvisioningNetworkGateway(inventory.provisioningNetworkGateway || ""); }, [inventory.provisioningNetworkGateway]);

  // Sync local state for BMC Verify CA
  useEffect(() => { setLocalBmcVerifyCA(inventory.bmcVerifyCA || ""); }, [inventory.bmcVerifyCA]);

  // Sync local state when store values change (for imports/loads) - Agent Options
  useEffect(() => { setLocalBootArtifactsBaseURL(inventory.bootArtifactsBaseURL || ""); }, [inventory.bootArtifactsBaseURL]);
  useEffect(() => {
    setLocalAdditionalEnabledCapabilities(
      Array.isArray(platformConfig.additionalEnabledCapabilities) ? platformConfig.additionalEnabledCapabilities.join(", ") : ""
    );
  }, [platformConfig.additionalEnabledCapabilities]);

  const updateInventory = (patch) => updateState({ hostInventory: { ...inventory, ...patch } });
  const updatePlatformConfig = (patch) => updateState({ platformConfig: { ...platformConfig, ...patch } });
  const updateAws = (patch) => updatePlatformConfig({ aws: { ...(platformConfig.aws || {}), ...patch } });
  const updateAzure = (patch) => updatePlatformConfig({ azure: { ...(platformConfig.azure || {}), ...patch } });
  const updateIbmCloud = (patch) => updatePlatformConfig({ ibmcloud: { ...(platformConfig.ibmcloud || {}), ...patch } });

  const fetchAmiFromInstaller = useCallback(
    async (region, force = false) => {
      if (!region) return;
      const key = `${selectedVersion}|${arch}|${region}`;
      setAmiLookup((prev) => ({ ...prev, loading: true, error: "", key }));
      try {
        const data = await apiFetch(
          `/api/aws/ami?version=${encodeURIComponent(selectedVersion)}&arch=${encodeURIComponent(arch)}&region=${encodeURIComponent(region)}${force ? "&force=true" : ""}`
        );
        updateAws({ amiId: data.ami, amiAutoFilled: true });
        setAmiLookup((prev) => ({ ...prev, loading: false, error: "", key }));
      } catch (err) {
        setAmiLookup((prev) => ({
          ...prev,
          loading: false,
          error: String(err?.message || err),
          key
        }));
      }
    },
    [selectedVersion, arch, updateAws]
  );

  const awsRegionForAutoFill = platformConfig.aws?.region;
  const awsAmiManuallySet = platformConfig.aws?.amiId && platformConfig.aws?.amiAutoFilled !== true;
  useEffect(() => {
    if (!showAwsAmiLookup || !awsRegionForAutoFill || awsAmiManuallySet) return;
    fetchAmiFromInstaller(awsRegionForAutoFill, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- stable primitive deps; fetchAmiFromInstaller identity changes on every render due to updateAws
  }, [showAwsAmiLookup, awsRegionForAutoFill, selectedVersion, arch]);

  const isAgentScenario = scenarioId === "bare-metal-agent" || scenarioId === "vsphere-agent";
  const showBootArtifactsBaseURL = isAgentScenario && isCatalogFieldVisible("bootArtifactsBaseURL", AGENT_CONFIG);
  const metaBootArtifacts = getParamMeta(scenarioId, "bootArtifactsBaseURL", AGENT_CONFIG, state);
  const requiredPathsAgent = getRequiredParamsForOutput(scenarioId, AGENT_CONFIG, state) || [];
  const isRequiredAgent = (path) => requiredPathsAgent.includes(path);
  const metaAwsRegion = getParamMeta(scenarioId, "platform.aws.region", INSTALL_CONFIG, state);
  const metaAwsHostedZone = getParamMeta(scenarioId, "platform.aws.hostedZone", INSTALL_CONFIG, state);
  const metaAwsHostedZoneRole = getParamMeta(scenarioId, "platform.aws.hostedZoneRole", INSTALL_CONFIG, state);
  const metaAwsLbType = getParamMeta(scenarioId, "platform.aws.lbType", INSTALL_CONFIG, state);
  const metaAwsSubnets = getParamMeta(scenarioId, "platform.aws.vpc.subnets", INSTALL_CONFIG, state);
  const metaAwsAmiID = getParamMeta(scenarioId, "platform.aws.amiID", INSTALL_CONFIG, state);
  const metaControlPlaneAwsType = getParamMeta(scenarioId, "controlPlane.platform.aws.type", INSTALL_CONFIG, state);
  const metaComputeAwsType = getParamMeta(scenarioId, "compute[].platform.aws.type", INSTALL_CONFIG, state);
  const showAwsWorkerInstanceType =
    scenarioId === "aws-govcloud-ipi" &&
    isCatalogFieldVisible("compute[].platform.aws.type", INSTALL_CONFIG);
  const metaPublish = getParamMeta(scenarioId, "publish", INSTALL_CONFIG, state);
  const metaCredentialsMode = getParamMeta(scenarioId, "credentialsMode", INSTALL_CONFIG, state);

  /** Azure Government IPI: show when catalog has platform.azure.cloudName. */
  const showAzureGovSection = catalogParams.some(
    (p) => p.path === "platform.azure.cloudName" && p.outputFile === INSTALL_CONFIG
  );
  const metaAzureCloudName = getParamMeta(scenarioId, "platform.azure.cloudName", INSTALL_CONFIG, state);
  const metaAzureRegion = getParamMeta(scenarioId, "platform.azure.region", INSTALL_CONFIG, state);
  const metaAzureResourceGroupName = getParamMeta(scenarioId, "platform.azure.resourceGroupName", INSTALL_CONFIG, state);
  const metaAzureBaseDomainResourceGroupName = getParamMeta(scenarioId, "platform.azure.baseDomainResourceGroupName", INSTALL_CONFIG, state);
  const showAzureAllowSharedKeyAccess = isCatalogFieldVisible("platform.azure.allowSharedKeyAccess", INSTALL_CONFIG);
  const showAzureBYOVNet = isCatalogFieldVisible("platform.azure.virtualNetwork", INSTALL_CONFIG);
  const showAzureSubnetsArray = isCatalogFieldVisible("platform.azure.subnets.name", INSTALL_CONFIG);

  /** IBM Cloud IPI: show when catalog has platform.ibmcloud.region. */
  const showIbmCloudSection = catalogParams.some(
    (p) => p.path === "platform.ibmcloud.region" && p.outputFile === INSTALL_CONFIG
  );
  const metaIbmRegion = getParamMeta(scenarioId, "platform.ibmcloud.region", INSTALL_CONFIG, state);
  const metaIbmResourceGroupName = getParamMeta(scenarioId, "platform.ibmcloud.resourceGroupName", INSTALL_CONFIG, state);
  const metaIbmNetworkResourceGroupName = getParamMeta(scenarioId, "platform.ibmcloud.networkResourceGroupName", INSTALL_CONFIG, state);
  const metaIbmVpcName = getParamMeta(scenarioId, "platform.ibmcloud.vpcName", INSTALL_CONFIG, state);
  const metaIbmControlPlaneSubnets = getParamMeta(scenarioId, "platform.ibmcloud.controlPlaneSubnets", INSTALL_CONFIG, state);
  const metaIbmComputeSubnets = getParamMeta(scenarioId, "platform.ibmcloud.computeSubnets", INSTALL_CONFIG, state);
  const metaIbmServiceEndpoints = getParamMeta(scenarioId, "platform.ibmcloud.serviceEndpoints", INSTALL_CONFIG, state);
  const metaIbmType = getParamMeta(scenarioId, "platform.ibmcloud.type", INSTALL_CONFIG, state);
  const metaIbmDedicatedHostsProfile = getParamMeta(scenarioId, "platform.ibmcloud.dedicatedHosts.profile", INSTALL_CONFIG, state);
  const metaIbmDedicatedHostsName = getParamMeta(scenarioId, "platform.ibmcloud.dedicatedHosts.name", INSTALL_CONFIG, state);
  const metaIbmDefaultMachineBootVolumeKey = getParamMeta(
    scenarioId,
    "platform.ibmcloud.defaultMachinePlatform.bootVolume.encryptionKey",
    INSTALL_CONFIG,
    state
  );
  const metaIbmControlPlaneBootVolumeKey = getParamMeta(
    scenarioId,
    "controlPlane.platform.ibmcloud.bootVolume.encryptionKey",
    INSTALL_CONFIG,
    state
  );
  const metaIbmComputeBootVolumeKey = getParamMeta(
    scenarioId,
    "compute[].platform.ibmcloud.bootVolume.encryptionKey",
    INSTALL_CONFIG,
    state
  );
  const ibmVpcMode = platformConfig.ibmcloud?.vpcMode || "existing-vpc";
  const isIbmExistingVpcMode = ibmVpcMode === "existing-vpc";
  const handleIbmDedicatedHostsProfileBlur = () => {
    const next = (localIbmDedicatedHostsProfile || "").trim();
    updateIbmCloud({
      dedicatedHostsProfile: localIbmDedicatedHostsProfile,
      ...(next ? { dedicatedHostsName: "" } : {})
    });
    if (next) {
      setLocalIbmDedicatedHostsName("");
    }
  };
  const handleIbmDedicatedHostsNameBlur = () => {
    const next = (localIbmDedicatedHostsName || "").trim();
    updateIbmCloud({
      dedicatedHostsName: localIbmDedicatedHostsName,
      ...(next ? { dedicatedHostsProfile: "" } : {})
    });
    if (next) {
      setLocalIbmDedicatedHostsProfile("");
    }
  };

  /** Nutanix IPI: show when catalog has platform.nutanix params. */
  const showNutanixIpiSection = catalogParams.some(
    (p) => (p.path === "platform.nutanix.prismCentral" || p.path === "platform.nutanix.subnet") && p.outputFile === INSTALL_CONFIG
  );
  const updateNutanix = (patch) => updatePlatformConfig({ nutanix: { ...(platformConfig.nutanix || {}), ...patch } });
  const metaNutanixEndpoint = getParamMeta(scenarioId, "platform.nutanix.prismCentral.endpoint.address", INSTALL_CONFIG, state);
  const metaNutanixPort = getParamMeta(scenarioId, "platform.nutanix.prismCentral.endpoint.port", INSTALL_CONFIG, state);
  const metaNutanixUsername = getParamMeta(scenarioId, "platform.nutanix.prismCentral.username", INSTALL_CONFIG, state);
  const metaNutanixPassword = getParamMeta(scenarioId, "platform.nutanix.prismCentral.password", INSTALL_CONFIG, state);
  const metaNutanixSubnet = getParamMeta(scenarioId, "platform.nutanix.subnet", INSTALL_CONFIG, state);
  const metaNutanixClusterName = getParamMeta(scenarioId, "platform.nutanix.clusterName", INSTALL_CONFIG, state);

  /** vSphere IPI/UPI: show when catalog has platform.vsphere params. */
  const showVsphereIpiSection = catalogParams.some(
    (p) => p.path === "platform.vsphere.vcenter" && p.outputFile === INSTALL_CONFIG
  );
  const showFailureDomainsSection = catalogParams.some(
    (p) => p.path === "platform.vsphere.failureDomains" && p.outputFile === INSTALL_CONFIG
  );
  const showFdTemplateField = catalogParams.some(
    (p) => p.path === "platform.vsphere.failureDomains[].topology.template" && p.outputFile === INSTALL_CONFIG
  );
  const metaVsphereVcenter = getParamMeta(scenarioId, "platform.vsphere.vcenter", INSTALL_CONFIG, state);
  const metaVsphereDatacenter = getParamMeta(scenarioId, "platform.vsphere.datacenter", INSTALL_CONFIG, state);
  const metaVsphereDefaultDatastore = getParamMeta(scenarioId, "platform.vsphere.defaultDatastore", INSTALL_CONFIG, state);
  const metaVsphereDiskType = getParamMeta(scenarioId, "platform.vsphere.diskType", INSTALL_CONFIG, state);
  const requiredPathsInstall = getRequiredParamsForOutput(scenarioId, INSTALL_CONFIG, state) || [];
  const isRequiredInstall = (path) => requiredPathsInstall.includes(path);

  const failureDomains = Array.isArray(platformConfig.vsphere?.failureDomains) ? platformConfig.vsphere.failureDomains : [];
  const setFailureDomains = (next) => updatePlatformConfig({ vsphere: { ...platformConfig.vsphere, failureDomains: next } });
  const addFailureDomain = () => setFailureDomains([...failureDomains, { name: `fd-${failureDomains.length}`, region: "", zone: "", server: "", topology: { computeCluster: "", datacenter: "", datastore: "", networks: [], folder: "", resourcePool: "", template: "" } }]);
  const removeFailureDomain = (index) => setFailureDomains(failureDomains.filter((_, i) => i !== index));
  const updateFailureDomain = (index, patch) => setFailureDomains(failureDomains.map((fd, i) => (i === index ? { ...fd, ...patch } : fd)));
  const updateFailureDomainTopology = (index, topPatch) => setFailureDomains(failureDomains.map((fd, i) => (i === index ? { ...fd, topology: { ...(fd.topology || {}), ...topPatch } } : fd)));

  useEffect(() => {
    if (!showFailureDomainsSection) return;
    const mode = platformConfig.vsphere?.placementMode || "failureDomains";
    const fds = platformConfig.vsphere?.failureDomains;
    if (mode === "failureDomains" && (!fds || fds.length === 0)) {
      updatePlatformConfig({
        vsphere: {
          ...platformConfig.vsphere,
          failureDomains: [{ name: "fd-0", region: "", zone: "", server: "", topology: { computeCluster: "", datacenter: "", datastore: "", networks: [], folder: "", resourcePool: "", template: "" } }]
        }
      });
    }
  }, [showFailureDomainsSection, platformConfig.vsphere?.placementMode, platformConfig.vsphere?.failureDomains?.length]);

  // Reset per-field touched state when placement mode changes so newly-revealed fields start pristine.
  const vsPlacementMode = platformConfig.vsphere?.placementMode || "failureDomains";
  useEffect(() => {
    setTouchedFields({});
  }, [vsPlacementMode]);

  /** Provisioning network section is IPI-only (installer-provisioned). UPI does not use installer-managed provisioning network; do not show for bare-metal-upi or bare-metal-agent. */
  const showProvisioningNetworkSection = scenarioId === "bare-metal-ipi" && catalogParams.some(
    (p) => p.path === "platform.baremetal.provisioningNetwork" && p.outputFile === INSTALL_CONFIG
  );
  const metaProvisioningNetwork = getParamMeta(scenarioId, "platform.baremetal.provisioningNetwork", INSTALL_CONFIG, state);
  const metaProvisioningCIDR = getParamMeta(scenarioId, "platform.baremetal.provisioningNetworkCIDR", INSTALL_CONFIG, state);
  const metaProvisioningInterface = getParamMeta(scenarioId, "platform.baremetal.provisioningNetworkInterface", INSTALL_CONFIG, state);
  const metaProvisioningDHCPRange = getParamMeta(scenarioId, "platform.baremetal.provisioningDHCPRange", INSTALL_CONFIG, state);
  const metaClusterProvisioningIP = getParamMeta(scenarioId, "platform.baremetal.clusterProvisioningIP", INSTALL_CONFIG, state);
  const metaProvisioningMAC = getParamMeta(scenarioId, "platform.baremetal.provisioningMACAddress", INSTALL_CONFIG, state);
  /**
   * New at OpenShift 4.22. Version gating is catalog-driven via
   * isCatalogFieldVisible, exactly as platform.baremetal.bmcVerifyCA was gated
   * when it arrived at 4.21 — so the control appears only on minors whose
   * catalog carries the row as supported-ui, and nothing needs editing at the
   * support flip.
   */
  const showProvisioningNetworkGateway = isCatalogFieldVisible("platform.baremetal.provisioningNetworkGateway", INSTALL_CONFIG);

  const provisioningNetworkOptions = Array.isArray(metaProvisioningNetwork?.allowed)
    ? metaProvisioningNetwork.allowed
    : ["Managed", "Unmanaged", "Disabled"];

  const showBmcVerifyCA = isCatalogFieldVisible("platform.baremetal.bmcVerifyCA", INSTALL_CONFIG)
    && !(scenarioId === "bare-metal-agent" && isAgentSingleNodeTopology(state.hostInventory?.nodes));

  const bmcVerifyCAAdvisory = useMemo(() => {
    const val = localBmcVerifyCA.trim();
    if (!val) return "";
    if (/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/.test(val)) return "";
    return "Content does not contain a complete PEM certificate block (-----BEGIN CERTIFICATE----- ... -----END CERTIFICATE-----). The upstream installer does not validate PEM format for this field, but the value may not work as intended.";
  }, [localBmcVerifyCA]);

  /** Advanced (gap remediation): show only when catalog has any of these params for this scenario. */
  const showComputeHyperthreading = isCatalogFieldVisible("compute[].hyperthreading", INSTALL_CONFIG);
  const showControlPlaneHyperthreading = isCatalogFieldVisible("controlPlane[].hyperthreading", INSTALL_CONFIG);
  const showBaselineCapabilitySet = isCatalogFieldVisible("capabilities.baselineCapabilitySet", INSTALL_CONFIG);
  const showAdditionalEnabledCapabilities = isCatalogFieldVisible("capabilities.additionalEnabledCapabilities", INSTALL_CONFIG);
  const showCapabilities = showBaselineCapabilitySet || showAdditionalEnabledCapabilities;
  const showCpuPartitioningMode = isCatalogFieldVisible("cpuPartitioningMode", INSTALL_CONFIG);
  const showFeatureSet = isCatalogFieldVisible("featureSet", INSTALL_CONFIG);
  const showFeatureGates = isCatalogFieldVisible("featureGates", INSTALL_CONFIG);
  const showMinimalISO = isAgentScenario && isCatalogFieldVisible("minimalISO", AGENT_CONFIG);
  /** Global folder/resource pool are deprecated (9.1.5); replacement is failureDomains[].topology.folder/resourcePool. Backend only uses vs.folder/vs.resourcePool for legacy path. */
  const showVsphereLegacyFolderResourcePool = showVsphereIpiSection && (platformConfig.vsphere?.placementMode === "legacy");
  const showAdvancedSection = showComputeHyperthreading || showControlPlaneHyperthreading || showCapabilities || showCpuPartitioningMode || showFeatureSet || showMinimalISO || showBootArtifactsBaseURL || showVsphereIpiSection;

  const metaComputeHyperthreading = getParamMeta(scenarioId, "compute[].hyperthreading", INSTALL_CONFIG, state);
  const metaControlPlaneHyperthreading = getParamMeta(scenarioId, "controlPlane[].hyperthreading", INSTALL_CONFIG, state);
  const metaBaselineCapability = getParamMeta(scenarioId, "capabilities.baselineCapabilitySet", INSTALL_CONFIG, state);
  const metaAdditionalCapabilities = getParamMeta(scenarioId, "capabilities.additionalEnabledCapabilities", INSTALL_CONFIG, state);
  const metaCpuPartitioningMode = getParamMeta(scenarioId, "cpuPartitioningMode", INSTALL_CONFIG, state);
  const metaFeatureSet = getParamMeta(scenarioId, "featureSet", INSTALL_CONFIG, state);
  const metaFeatureGates = getParamMeta(scenarioId, "featureGates", INSTALL_CONFIG, state);
  const metaMinimalISO = getParamMeta(scenarioId, "minimalISO", AGENT_CONFIG, state);

  const hyperthreadingOptions = ["Enabled", "Disabled"];
  const featureSetOptions = ["TechPreviewNoUpgrade", "CustomNoUpgrade", "LatencyMitigating"];
  const baselineCapabilityOptions = Array.isArray(metaBaselineCapability?.allowed) ? metaBaselineCapability.allowed : ["None", "v4.11", "v4.12", "v4.20", "vCurrent"];
  const cpuPartitioningOptions = Array.isArray(metaCpuPartitioningMode?.allowed) ? metaCpuPartitioningMode.allowed : ["None", "AllNodes"];

  return (
    <div className="step platform-specifics">
      <div className="step-header sticky">
        <div className="step-header-main">
          <h2>Platform Specifics</h2>
          <p className="subtle">Cluster-level platform and agent options for this scenario.</p>
        </div>
      </div>

      <div className="step-body">
        {state.reviewFlags?.["platform-specifics"] && state.ui?.visitedSteps?.["platform-specifics"] ? (
          <Banner variant="warning">
            Version or upstream selections changed. Review this page to ensure settings are still valid.
            <div className="actions">
              <Button variant="secondary" onClick={() => updateState({ reviewFlags: { ...state.reviewFlags, "platform-specifics": false } })}>
                Re-evaluate this page
              </Button>
            </div>
          </Banner>
        ) : null}
        {showAwsGovcloudSection && (() => {
          const awsVpcMode = platformConfig.aws?.vpcMode || "installer-managed";
          const rawEntries = platformConfig.aws?.subnetEntries;
          const awsSubnetList = Array.isArray(rawEntries) && rawEntries.length > 0
            ? rawEntries
            : (platformConfig.aws?.subnets || "").split(",").map((s) => ({ id: s.trim(), roles: [] })).filter((e) => e.id).length > 0
              ? (platformConfig.aws?.subnets || "").split(",").map((s) => ({ id: s.trim(), roles: [] })).filter((e) => e.id)
              : [{ id: "", roles: [] }];
          const setAwsSubnetEntries = (entries) => updateAws({ subnetEntries: entries });
          const addAwsSubnet = () => setAwsSubnetEntries([...awsSubnetList, { id: "", roles: [] }]);
          const updateAwsSubnetAt = (index, patch) => {
            const next = awsSubnetList.map((e, i) => i === index ? { ...e, ...patch } : e);
            setAwsSubnetEntries(next);
          };
          const removeAwsSubnetAt = (index) => setAwsSubnetEntries(awsSubnetList.filter((_, i) => i !== index));

          // Service endpoints state and helpers
          const awsServiceEndpoints = Array.isArray(platformConfig.aws?.serviceEndpoints)
            ? platformConfig.aws.serviceEndpoints
            : [];
          const setAwsServiceEndpoints = (endpoints) => updateAws({ serviceEndpoints: endpoints });
          const addAwsServiceEndpoint = () => setAwsServiceEndpoints([...awsServiceEndpoints, { name: "", url: "" }]);
          const updateAwsServiceEndpointAt = (index, patch) => {
            const next = awsServiceEndpoints.map((e, i) => i === index ? { ...e, ...patch } : e);
            setAwsServiceEndpoints(next);
          };
          const removeAwsServiceEndpointAt = (index) => setAwsServiceEndpoints(awsServiceEndpoints.filter((_, i) => i !== index));

          return (
            <section className="card">
              <div className="card-header">
                <h3 className="card-title">AWS GovCloud {scenarioId === "aws-govcloud-upi" ? "UPI" : "IPI"}</h3>
                <div className="card-subtitle">Region, VPC mode, optional Route 53, instance types, and publish/credentials. Grouped for clarity.</div>
              </div>
              <div className="card-body">
                {!versionConfirmed && (
                  <div className="note warning platform-specifics-ami-hint">
                    Confirm the release version in Blueprint to unlock region list and RHCOS AMI auto-discovery.
                  </div>
                )}

                <h4 className="platform-specifics-subsection">Region &amp; AMI</h4>
                {showAwsAmiLookup && awsRegions.length > 0 && (
                  <p className="note subtle platform-specifics-region-note">Regions from installer stream metadata.</p>
                )}
                {showAwsAmiLookup && awsRegions.length === 0 && (
                  <p className="note subtle platform-specifics-region-note">Using archived region list. Installer metadata will replace this when the background download completes.</p>
                )}
                <div className="field-grid">
                  <div className="field-control-stack">
                  <FieldLabelWithInfo
                    label="AWS GovCloud region"
                    hint={hints.awsAwsGovCloudRegion}
                    required={metaAwsRegion?.required || isRequiredInstall("platform.aws.region")}
                  >
                    <select
                      value={platformConfig.aws?.region || ""}
                      onChange={(e) => { markTouched("awsRegion"); updateAws({ region: e.target.value }); }}
                      onBlur={() => markTouched("awsRegion")}
                      style={{ maxWidth: "280px" }}
                      className={fieldErrorVisible("awsRegion") ? "input-error" : ""}
                      aria-invalid={fieldErrorVisible("awsRegion") ? "true" : undefined}
                      aria-describedby={fieldErrorVisible("awsRegion") ? "error-awsRegion" : undefined}
                    >
                      <option value="" disabled>Select a region</option>
                      {(awsRegions.length > 0 ? awsRegions : AWS_GOVCLOUD_ARCHIVED_REGIONS).map((r) => (
                        <option key={r} value={r}>{r}</option>
                      ))}
                    </select>
                  </FieldLabelWithInfo>
                  <div className="field-control-support">
                    {fieldErrorVisible("awsRegion") && <span id="error-awsRegion" className="field-error">{fieldErrors.awsRegion}</span>}
                  </div>
                  </div>
                  <FieldLabelWithInfo
                    label="RHCOS AMI ID (optional; gov/secret regions)"
                    hint={hints.awsRhcosAMIID}
                  >
                    <div className="platform-specifics-ami-inline">
                      <input
                        className="platform-specifics-ami-input-wide"
                        value={localAwsAmiId}
                        onChange={(e) => setLocalAwsAmiId(e.target.value)}
                        onBlur={() => updateAws({ amiId: localAwsAmiId, amiAutoFilled: false })}
                        placeholder={platformConfig.aws?.region ? "ami-xxxxxxxx" : "Select region first"}
                        disabled={amiLookup.loading}
                      />
                      {platformConfig.aws?.amiAutoFilled && platformConfig.aws?.amiId && !amiLookup.loading && (
                        <span className="platform-specifics-ami-badge" title="Filled from installer stream metadata">Auto-filled</span>
                      )}
                      {amiLookup.loading && <span className="platform-specifics-ami-loading" aria-hidden>Loading…</span>}
                      <button
                        type="button"
                        className="ghost"
                        disabled={!showAwsAmiLookup || !platformConfig.aws?.region || amiLookup.loading}
                        onClick={() => fetchAmiFromInstaller(platformConfig.aws?.region, true)}
                        title="Fetch recommended AMI from installer metadata"
                      >
                        Refresh from installer
                      </button>
                    </div>
                  </FieldLabelWithInfo>
                  {amiLookup.error ? (
                    <div className="note warning" style={{ gridColumn: "1 / -1" }}>{amiLookup.error}</div>
                  ) : null}
                </div>

                <h4 className="platform-specifics-subsection">VPC &amp; subnets</h4>
                <p className="note subtle" style={{ marginTop: 0, marginBottom: 8 }}>
                  Choose whether the installer creates a new VPC and subnets (default) or you provide existing subnet IDs. Subnet IDs here are for AWS VPC only; they are not derived from the Networking tab (machine/cluster/service CIDRs).
                </p>
                <div className="field-grid">
                  <FieldLabelWithInfo
                    label="VPC mode"
                    hint={hints.awsVpcMode}
                  >
                    <select
                      value={awsVpcMode}
                      onChange={(e) => updateAws({ vpcMode: e.target.value })}
                      style={{ maxWidth: "320px" }}
                    >
                      <option value="installer-managed">Installer-managed VPC (default)</option>
                      <option value="existing">Existing VPC/subnets</option>
                    </select>
                  </FieldLabelWithInfo>
                </div>
                {awsVpcMode === "existing" && (
                  <div className="field-grid field-grid--no-paired-layout">
                    <div style={{ gridColumn: "1 / -1" }}>
                      <FieldLabelWithInfo
                        label="Subnet IDs (required for existing VPC)"
                        hint={hints.awsSubnetIDs}
                        required
                      />
                      <div className="list" style={{ marginTop: 6 }}>
                        {(awsSubnetList.length ? awsSubnetList : [{ id: "", roles: [] }]).map((entry, idx) => {
                          const idVal = entry?.id ?? "";
                          const rolesVal = Array.isArray(entry?.roles) ? entry.roles : [];
                          return (
                            <div key={idx} className="list-item platform-specifics-aws-subnet-row">
                              <input
                                value={idVal}
                                onChange={(e) => updateAwsSubnetAt(idx, { id: e.target.value, roles: rolesVal })}
                                placeholder="subnet-xxxxxxxxx"
                                style={{ flex: "1 1 140px", minWidth: 120 }}
                              />
                              <FieldLabelWithInfo
                                label="Roles (optional)"
                                hint={hints.awsRoles}
                              >
                                <select
                                  multiple
                                  value={rolesVal}
                                  onChange={(e) => updateAwsSubnetAt(idx, { id: idVal, roles: [...e.target.selectedOptions].map((o) => o.value) })}
                                  size={3}
                                  style={{ minWidth: 180 }}
                                  aria-label="Subnet roles"
                                >
                                  {AWS_SUBNET_ROLES_ALLOWED.map((r) => (
                                    <option key={r} value={r}>{r}</option>
                                  ))}
                                </select>
                              </FieldLabelWithInfo>
                              <button type="button" className="ghost" onClick={() => removeAwsSubnetAt(idx)} aria-label="Remove subnet">Remove</button>
                            </div>
                          );
                        })}
                        <button type="button" className="ghost" onClick={addAwsSubnet} style={{ marginTop: 4 }}>Add subnet</button>
                      </div>
                    </div>
                  </div>
                )}

                <h4 className="platform-specifics-subsection">Route 53 (optional)</h4>
                <div className="field-grid">
                  <FieldLabelWithInfo
                    label="Hosted zone ID (omit if not using Route 53)"
                    hint={hints.awsHostedZoneID}
                  >
                    <input
                      value={localAwsHostedZone}
                      onChange={(e) => setLocalAwsHostedZone(e.target.value)}
                      onBlur={() => updateAws({ hostedZone: localAwsHostedZone })}
                      placeholder="Z1234567890"
                      style={{ maxWidth: "280px" }}
                    />
                  </FieldLabelWithInfo>
                  <label className="host-inventory-v2-checkbox-label" style={{ gridColumn: "1 / -1" }}>
                    <input
                      type="checkbox"
                      checked={!!platformConfig.aws?.hostedZoneSharedVpc}
                      onChange={(e) => updateAws({ hostedZoneSharedVpc: e.target.checked })}
                      aria-label="Hosted zone in another account (shared VPC)"
                    />
                    {" "}Hosted zone is in another account (shared VPC)
                  </label>
                  {platformConfig.aws?.hostedZoneSharedVpc ? (
                    <FieldLabelWithInfo
                      label="Hosted zone role ARN (required for shared VPC)"
                      hint={hints.awsHostedZoneRoleARN}
                    >
                      <input
                        value={localAwsHostedZoneRole}
                        onChange={(e) => setLocalAwsHostedZoneRole(e.target.value)}
                        onBlur={() => updateAws({ hostedZoneRole: localAwsHostedZoneRole })}
                        placeholder="arn:aws-us-gov:iam::123:role/HostedZoneRole"
                        style={{ maxWidth: "400px" }}
                      />
                    </FieldLabelWithInfo>
                  ) : null}
                </div>

                <h4 className="platform-specifics-subsection">Load balancer</h4>
                <div className="field-grid">
                  <FieldLabelWithInfo
                    label="Load balancer type (optional)"
                    hint={hints.awsLoadBalancerType}
                  >
                    <select
                      value={platformConfig.aws?.lbType || ""}
                      onChange={(e) => updateAws({ lbType: e.target.value })}
                      style={{ maxWidth: "280px" }}
                    >
                      <option value="" disabled>Not set</option>
                      <option value="Classic">Classic</option>
                      <option value="NLB">NLB</option>
                    </select>
                  </FieldLabelWithInfo>
                </div>

                {scenarioId === "aws-govcloud-ipi" && (
                  <>
                    <h4 className="platform-specifics-subsection">Instance types (IPI)</h4>
                    <div className="field-grid">
                      <FieldLabelWithInfo
                        label="Control plane instance type (optional)"
                        hint={hints.awsControlPlaneInstanceType}
                      >
                        <input
                          value={localAwsControlPlaneInstanceType}
                          onChange={(e) => setLocalAwsControlPlaneInstanceType(e.target.value)}
                          onBlur={() => updateAws({ controlPlaneInstanceType: localAwsControlPlaneInstanceType })}
                          list="aws-govcloud-instance-types"
                          placeholder="e.g. m5.xlarge"
                          style={{ maxWidth: "280px" }}
                        />
                      </FieldLabelWithInfo>
                      {showAwsWorkerInstanceType && (
                      <FieldLabelWithInfo
                        label="Worker instance type (optional)"
                        hint={hints.awsWorkerInstanceType}
                      >
                        <input
                          value={localAwsWorkerInstanceType}
                          onChange={(e) => setLocalAwsWorkerInstanceType(e.target.value)}
                          onBlur={() => updateAws({ workerInstanceType: localAwsWorkerInstanceType })}
                          list="aws-govcloud-instance-types"
                          placeholder="e.g. m5.large"
                          style={{ maxWidth: "280px" }}
                        />
                      </FieldLabelWithInfo>
                      )}
                      {isCatalogFieldVisible("controlPlane.platform.aws.cpuOptions.confidentialCompute", INSTALL_CONFIG) && (
                      <div className="field-control-stack">
                      <FieldLabelWithInfo
                        label="Confidential compute (optional)"
                        hint={"Introduced in OpenShift " + fieldIntroducedIn("controlPlane.platform.aws.cpuOptions.confidentialCompute", INSTALL_CONFIG) + `. Confidential compute policy for control plane instances.

**Use installer default:** No cpuOptions emitted — the installer uses its own default (currently Disabled).

**Disabled:** Explicitly disables confidential computing for control plane instances. The cpuOptions block is emitted with confidentialCompute set to Disabled.

**AMD SEV-SNP:** Requests AMD Secure Encrypted Virtualization — Secure Nested Paging for control plane instances. Encrypts VM memory in hardware, isolating it from the hypervisor and other VMs.

**Compatibility requirements:**
AMD SEV-SNP requires a compatible AWS instance type, region, and AMI. This application does not verify that AWS compatibility offline. Incompatible infrastructure can cause provisioning failure.

Emitted to \`controlPlane.platform.aws.cpuOptions.confidentialCompute\` in install-config.yaml.`}
                      >
                        <select
                          value={platformConfig.aws?.cpuOptions?.confidentialCompute || ""}
                          onChange={(e) => {
                            const val = e.target.value;
                            if (val === "") {
                              updateAws({ cpuOptions: undefined });
                            } else {
                              updateAws({ cpuOptions: { confidentialCompute: val } });
                            }
                          }}
                          aria-label="Confidential compute policy"
                        >
                          <option value="">Use installer default</option>
                          <option value="Disabled">Disabled</option>
                          <option value="AMDEncryptedVirtualizationNestedPaging">AMD SEV-SNP</option>
                        </select>
                      </FieldLabelWithInfo>
                      <div className="field-control-support">
                        {fieldAnnotation("controlPlane.platform.aws.cpuOptions.confidentialCompute", INSTALL_CONFIG).isIntroduced && (
                          <div className="field-helper" data-version-annotation="introduced">New in OpenShift {selectedMinor}</div>
                        )}
                        {platformConfig.aws?.cpuOptions?.confidentialCompute === "AMDEncryptedVirtualizationNestedPaging" && (
                          <div className="field-helper">
                            AMD SEV-SNP requires a compatible AWS instance type, region, and AMI. This application does not verify that AWS compatibility offline.
                          </div>
                        )}
                      </div>
                      </div>
                      )}
                    </div>
                    <h4 className="platform-specifics-subsection">Root volume (optional)</h4>
                    <p className="note subtle" style={{ marginTop: 0, marginBottom: 8 }}>
                      Size and type for control plane and compute root volumes (see compute.platform.aws.rootVolume, controlPlane.platform.aws.rootVolume). Emitted only when set.
                    </p>
                    <div className="field-grid">
                      <FieldLabelWithInfo
                        label="Root volume size (GiB)"
                        hint={hints.awsRootVolumeSize}
                        className="field-short"
                      >
                        <input
                          type="number"
                          min={1}
                          max={9999}
                          value={localAwsRootVolumeSize}
                          onChange={(e) => setLocalAwsRootVolumeSize(e.target.value)}
                          onBlur={() => updateAws({ rootVolumeSize: localAwsRootVolumeSize === "" ? undefined : Number(localAwsRootVolumeSize) })}
                          placeholder="omit"
                        />
                      </FieldLabelWithInfo>
                      <FieldLabelWithInfo
                        label="Root volume type"
                        hint={hints.awsRootVolumeType}
                        className="field-medium"
                      >
                        <input
                          value={localAwsRootVolumeType}
                          onChange={(e) => setLocalAwsRootVolumeType(e.target.value)}
                          onBlur={() => updateAws({ rootVolumeType: localAwsRootVolumeType || undefined })}
                          placeholder="e.g. gp3"
                        />
                      </FieldLabelWithInfo>
                      <FieldLabelWithInfo
                        label="Root volume IOPS (optional)"
                        hint={hints.awsRootVolumeIOPS}
                        className="field-short"
                      >
                        <input
                          type="number"
                          min={100}
                          max={256000}
                          value={localAwsRootVolumeIops}
                          onChange={(e) => setLocalAwsRootVolumeIops(e.target.value)}
                          onBlur={() => updateAws({ rootVolumeIops: localAwsRootVolumeIops === "" ? undefined : Number(localAwsRootVolumeIops) })}
                          placeholder="omit"
                        />
                      </FieldLabelWithInfo>
                      {isCatalogFieldVisible("controlPlane.platform.aws.rootVolume.throughput", INSTALL_CONFIG) && (
                      <div className="field-control-stack">
                      <FieldLabelWithInfo
                        label="Root volume throughput (MiB/s)"
                        hint={"Introduced in OpenShift " + fieldIntroducedIn("controlPlane.platform.aws.rootVolume.throughput", INSTALL_CONFIG) + `. Provisioned throughput in MiB/s for EBS root volumes. Only applicable to gp3 volume type. Leave blank to use the AWS default (125 MiB/s for gp3).

**Range:** 125 to 2000 MiB/s (integer values only).

**When needed:**
gp3 volumes default to 125 MiB/s throughput. Increase when workloads require sustained sequential I/O (log streaming, large container image pulls, etcd snapshots on control plane). Most clusters perform well with the default.

**How it's used:**
Emitted to \`controlPlane.platform.aws.rootVolume.throughput\` and \`compute[].platform.aws.rootVolume.throughput\` in install-config.yaml. Applied to all cluster nodes (control plane and workers).

**Important:**
Higher throughput increases EBS costs. Only valid for gp3 volumes — invalid for gp2, io1, io2.`}
                        className="field-short"
                      >
                        <input
                          type="number"
                          min={125}
                          max={2000}
                          step={1}
                          value={localAwsRootVolumeThroughput}
                          onChange={(e) => {
                            const raw = e.target.value;
                            setLocalAwsRootVolumeThroughput(raw);
                            // Commit valid edits as they are typed so the live
                            // YAML preview tracks the field like the other
                            // numeric controls. Intermediate invalid text is
                            // held in local state only: canonical state keeps
                            // its last good value and the error is still
                            // surfaced on blur, preserving first-entry/touch
                            // validation behaviour.
                            commitAwsRootVolumeThroughput(raw, { surfaceError: false });
                          }}
                          onBlur={() => {
                            commitAwsRootVolumeThroughput(localAwsRootVolumeThroughput, { surfaceError: true });
                          }}
                          aria-invalid={awsThroughputError ? "true" : undefined}
                          aria-describedby={awsThroughputError ? "aws-throughput-error" : undefined}
                          placeholder="omit"
                        />
                      </FieldLabelWithInfo>
                      <div className="field-control-support">
                        {awsThroughputError && (
                          <div id="aws-throughput-error" className="field-error" role="alert">
                            {awsThroughputError}
                          </div>
                        )}
                        {fieldAnnotation("controlPlane.platform.aws.rootVolume.throughput", INSTALL_CONFIG).isIntroduced && (
                          <div className="field-helper" data-version-annotation="introduced">New in OpenShift {selectedMinor}</div>
                        )}
                        <div className="field-helper">
                          125–2000 MiB/s, gp3 only
                        </div>
                      </div>
                      </div>
                      )}
                      <FieldLabelWithInfo
                        label="Root volume KMS Key ARN (optional)"
                        hint={hints.awsRootVolumeKMSKeyARN}
                        className="field-long"
                      >
                        <input
                          value={localAwsRootVolumeKmsKeyArn}
                          onChange={(e) => setLocalAwsRootVolumeKmsKeyArn(e.target.value)}
                          onBlur={() => updateAws({ rootVolumeKmsKeyArn: localAwsRootVolumeKmsKeyArn || undefined })}
                          placeholder="arn:aws-us-gov:kms:region:account:key/key-id"
                          style={{ maxWidth: "500px" }}
                        />
                      </FieldLabelWithInfo>
                    </div>
                  </>
                )}

                {(scenarioId === "aws-govcloud-ipi" || scenarioId === "aws-govcloud-upi") ? (
                  <>
                    <h4 className="platform-specifics-subsection">Machine counts</h4>
                    <p className="note subtle" style={{ marginTop: 0, marginBottom: 8 }}>
                      Control plane and worker replica counts for install-config. AWS does not use host inventory; set counts here.
                    </p>
                    <div className="field-grid">
                      <FieldLabelWithInfo
                        label="Control plane replicas"
                        hint={hints.awsControlPlaneReplicas}
                        className="field-short"
                      >
                        <input
                          type="number"
                          min={1}
                          max={9}
                          value={platformConfig.controlPlaneReplicas ?? 3}
                          onChange={(e) => {
                            const v = e.target.value === "" ? undefined : Number(e.target.value);
                            updatePlatformConfig({ controlPlaneReplicas: v });
                          }}
                        />
                      </FieldLabelWithInfo>
                      <FieldLabelWithInfo
                        label="Compute (worker) replicas"
                        hint={hints.awsComputeReplicas}
                        className="field-short"
                      >
                        <input
                          type="number"
                          min={0}
                          max={100}
                          value={platformConfig.computeReplicas ?? 0}
                          onChange={(e) => {
                            const v = e.target.value === "" ? undefined : Number(e.target.value);
                            updatePlatformConfig({ computeReplicas: v });
                          }}
                        />
                      </FieldLabelWithInfo>
                    </div>

                    <h4 className="platform-specifics-subsection">Default machine platform (optional)</h4>
                    <p className="note subtle" style={{ marginTop: 0, marginBottom: 8 }}>
                      Default platform-specific configuration applied to all machine pools unless overridden.
                    </p>
                    <div className="field-grid">
                      <FieldLabelWithInfo
                        label="Default IAM instance profile (optional)"
                        hint={hints.awsDefaultIAMInstanceProfile}
                      >
                        <input
                          value={platformConfig.aws?.defaultMachinePlatformIamProfile || ""}
                          onChange={(e) => updateAws({ defaultMachinePlatformIamProfile: e.target.value || undefined })}
                          placeholder="arn:aws-us-gov:iam::account:instance-profile/name"
                          style={{ maxWidth: "500px" }}
                        />
                      </FieldLabelWithInfo>
                      <FieldLabelWithInfo
                        label="Default availability zones (optional)"
                        hint={hints.awsDefaultAvailabilityZones}
                      >
                        <CommaListInput
                          value={platformConfig.aws?.defaultMachinePlatformZones || []}
                          separator=","
                          onCommit={(zones) => updateAws({ defaultMachinePlatformZones: zones.length > 0 ? zones : undefined })}
                          placeholder="e.g. us-gov-west-1a,us-gov-west-1b,us-gov-west-1c"
                          style={{ maxWidth: "500px" }}
                        />
                      </FieldLabelWithInfo>
                    </div>
                  </>
                ) : null}

                {/* Datalist for instance type autocomplete */}
                <datalist id="aws-govcloud-instance-types">
                  {AWS_INSTANCE_TYPES.map((type) => (
                    <option key={type.value} value={type.value}>
                      {type.label}
                    </option>
                  ))}
                </datalist>

                <h4 className="platform-specifics-subsection">Publish &amp; credentials</h4>
                <div className="field-grid">
                  <FieldLabelWithInfo
                    label="Publish (optional)"
                    hint={hints.awsPublish}
                  >
                    <select
                      value={platformConfig.publish || metaPublish?.default || "External"}
                      onChange={(e) => updatePlatformConfig({ publish: e.target.value })}
                      style={{ maxWidth: "280px" }}
                    >
                      <option value="External">External</option>
                      <option value="Internal">Internal</option>
                    </select>
                  </FieldLabelWithInfo>
                  <FieldLabelWithInfo
                    label="Credentials mode (optional)"
                    hint={hints.awsCredentialsMode}
                  >
                    <select
                      value={platformConfig.credentialsMode || ""}
                      onChange={(e) => updatePlatformConfig({ credentialsMode: e.target.value })}
                      style={{ maxWidth: "280px" }}
                    >
                      <option value="" disabled>Not set</option>
                      <option value="Mint">Mint</option>
                      <option value="Passthrough">Passthrough</option>
                      <option value="Manual">Manual</option>
                    </select>
                  </FieldLabelWithInfo>
                </div>

                <h4 className="platform-specifics-subsection">Service endpoints (optional)</h4>
                <p className="note subtle" style={{ marginTop: 0, marginBottom: 8 }}>
                  Custom VPC endpoint URLs for AWS services when public AWS API endpoints are not reachable (airgap, restricted regions, PrivateLink-only access). Leave empty for standard AWS API connectivity.
                </p>
                <div style={{ marginTop: 12 }}>
                  <FieldLabelWithInfo
                    label="Custom service endpoints"
                    hint={hints.awsCustomServiceEndpoints}
                  />
                  <div className="list" style={{ marginTop: 6 }}>
                    {(awsServiceEndpoints.length ? awsServiceEndpoints : [{ name: "", url: "" }]).map((entry, idx) => {
                      const nameVal = entry?.name ?? "";
                      const urlVal = entry?.url ?? "";
                      return (
                        <div key={idx} className="list-item" style={{ display: "flex", gap: 8, alignItems: "flex-start" }}>
                          <input
                            value={nameVal}
                            onChange={(e) => updateAwsServiceEndpointAt(idx, { name: e.target.value, url: urlVal })}
                            placeholder="e.g. ec2"
                            style={{ flex: "0 1 200px", minWidth: 120 }}
                            aria-label="Service name"
                          />
                          <input
                            value={urlVal}
                            onChange={(e) => updateAwsServiceEndpointAt(idx, { name: nameVal, url: e.target.value })}
                            placeholder="https://service.region.vpce.amazonaws.com"
                            style={{ flex: "1 1 400px", minWidth: 200 }}
                            aria-label="Service endpoint URL"
                          />
                          <button type="button" className="ghost" onClick={() => removeAwsServiceEndpointAt(idx)} aria-label="Remove endpoint">Remove</button>
                        </div>
                      );
                    })}
                    <button type="button" className="ghost" onClick={addAwsServiceEndpoint} style={{ marginTop: 4 }}>Add endpoint</button>
                  </div>
                </div>
              </div>
            </section>
          );
        })()}

        {scenarioId === "bare-metal-agent" && (
          <section className="card">
            <div className="card-header">
              <h3 className="card-title">Bare Metal Agent — install-config options</h3>
              <p className="card-subtitle">Optional Day-2 bare metal content in install-config (not used during initial provisioning).</p>
            </div>
            <div className="card-body">
              <OptionRow
                title="Include optional Day-2 bare metal fields in install-config"
                description="When enabled, install-config can include §9.1.4 optional platform.baremetal provisioning* (when set) and hosts[] with name, bootMACAddress, and bmc only (not used during initial provisioning). role and rootDeviceHints stay in agent-config only. When disabled, install-config stays minimal (apiVIPs/ingressVIPs) and agent-config carries install-time host fields."
              >
                <Switch
                  checked={!!inventory.includeBareMetalDay2InInstallConfig}
                  onChange={(checked) => updateInventory({ includeBareMetalDay2InInstallConfig: checked })}
                  aria-label="Include optional Day-2 bare metal in install-config"
                />
              </OptionRow>
              <p className="note subtle" style={{ marginTop: 8, marginBottom: 0 }}>
                Enabled: optional <code>platform.baremetal.provisioningNetwork</code> (Managed or Disabled), related provisioning* keys when set, and <code>hosts[]</code> with <code>name</code>, <code>bootMACAddress</code>, <code>bmc.*</code> only (§9.1.4; not used during initial provisioning). <code>role</code> and <code>rootDeviceHints</code> are not in install-config—use Host Inventory for agent-config. Disabled: <code>apiVIPs</code>/<code>ingressVIPs</code> only on <code>platform.baremetal</code>.
              </p>
            </div>
          </section>
        )}

        {showAzureGovSection && (
          <section className="card">
            <div className="card-header">
              <h3 className="card-title">Azure Government IPI</h3>
              <div className="card-subtitle">Cloud name, region, resource groups, and cluster publish/credentials options for Azure Government.</div>
            </div>
            <div className="card-body">
              <div className="field-grid" style={{ marginTop: 12 }}>
                <div className="field-control-stack">
                <FieldLabelWithInfo
                  label="Region"
                  hint={hints.azureRegion}
                  required={metaAzureRegion?.required || isRequiredInstall("platform.azure.region")}
                >
                  <input
                    value={localAzureRegion}
                    onChange={(e) => setLocalAzureRegion(e.target.value)}
                    onBlur={() => { markTouched("azureRegion"); updateAzure({ region: localAzureRegion }); }}
                    placeholder="e.g. usgovvirginia"
                    className={fieldErrorVisible("azureRegion") ? "input-error" : ""}
                    aria-invalid={fieldErrorVisible("azureRegion") ? "true" : undefined}
                    aria-describedby={fieldErrorVisible("azureRegion") ? "error-azureRegion" : undefined}
                  />
                </FieldLabelWithInfo>
                <div className="field-control-support">
                  {fieldErrorVisible("azureRegion") && <span id="error-azureRegion" className="field-error">{fieldErrors.azureRegion}</span>}
                </div>
                </div>
                <FieldLabelWithInfo
                  label="Resource group name"
                  hint={hints.azureResourceGroupName}
                  required={metaAzureResourceGroupName?.required || isRequiredInstall("platform.azure.resourceGroupName")}
                >
                  <input
                    value={localAzureResourceGroupName}
                    onChange={(e) => setLocalAzureResourceGroupName(e.target.value)}
                    onBlur={() => updateAzure({ resourceGroupName: localAzureResourceGroupName })}
                    placeholder="Existing resource group for cluster"
                  />
                </FieldLabelWithInfo>
                <div className="field-control-stack">
                <FieldLabelWithInfo
                  label="Base domain resource group"
                  hint={hints.azureBaseDomainResourceGroup}
                  required={metaAzureBaseDomainResourceGroupName?.required || isRequiredInstall("platform.azure.baseDomainResourceGroupName")}
                >
                  <input
                    value={localAzureBaseDomainResourceGroupName}
                    onChange={(e) => setLocalAzureBaseDomainResourceGroupName(e.target.value)}
                    onBlur={() => { markTouched("azureBaseDomainResourceGroupName"); updateAzure({ baseDomainResourceGroupName: localAzureBaseDomainResourceGroupName }); }}
                    placeholder="Resource group containing DNS zone for base domain"
                    className={fieldErrorVisible("azureBaseDomainResourceGroupName") ? "input-error" : ""}
                    aria-invalid={fieldErrorVisible("azureBaseDomainResourceGroupName") ? "true" : undefined}
                    aria-describedby={fieldErrorVisible("azureBaseDomainResourceGroupName") ? "error-azureBaseDomainResourceGroupName" : undefined}
                  />
                </FieldLabelWithInfo>
                <div className="field-control-support">
                  {fieldErrorVisible("azureBaseDomainResourceGroupName") && <span id="error-azureBaseDomainResourceGroupName" className="field-error">{fieldErrors.azureBaseDomainResourceGroupName}</span>}
                </div>
                </div>
                {showAzureBYOVNet && (
                <FieldLabelWithInfo
                  label="VNet mode"
                  hint={hints.azureVnetMode}
                >
                  <select
                    value={platformConfig.azure?.vnetMode || "installer-managed"}
                    onChange={(e) => updateAzure({ vnetMode: e.target.value })}
                    style={{ maxWidth: "320px" }}
                  >
                    <option value="installer-managed">Installer-managed VNet (default)</option>
                    <option value="existing-vnet">Existing VNet</option>
                  </select>
                </FieldLabelWithInfo>
                )}
              </div>
              {showAzureBYOVNet && platformConfig.azure?.vnetMode === "existing-vnet" && (() => {
                const azureNodeSubnets = Array.isArray(platformConfig.azure?.nodeSubnets) ? platformConfig.azure.nodeSubnets : [];
                const canAddNodeSubnet = showAzureSubnetsArray;
                const nodeSubnetDisplay = azureNodeSubnets.length > 0 ? azureNodeSubnets : [""];
                const updateNodeSubnetAt = (index, value) => {
                  if (azureNodeSubnets.length === 0 && index === 0) {
                    updateAzure({ nodeSubnets: [value] });
                  } else {
                    const next = azureNodeSubnets.map((s, i) => i === index ? value : s);
                    updateAzure({ nodeSubnets: next });
                  }
                };
                const addNodeSubnet = () => updateAzure({ nodeSubnets: [...azureNodeSubnets, ""] });
                const removeNodeSubnetAt = (index) => updateAzure({ nodeSubnets: azureNodeSubnets.filter((_, i) => i !== index) });
                return (
                  <div className="field-grid" style={{ marginTop: 8 }}>
                    <FieldLabelWithInfo
                      label="Virtual network name"
                      hint={hints.azureVirtualNetworkName}
                      required
                    >
                      <input
                        value={localAzureVirtualNetwork}
                        onChange={(e) => setLocalAzureVirtualNetwork(e.target.value)}
                        onBlur={() => updateAzure({ virtualNetwork: localAzureVirtualNetwork })}
                        placeholder="Existing VNet name"
                      />
                    </FieldLabelWithInfo>
                    <FieldLabelWithInfo
                      label="Network resource group"
                      hint={hints.azureNetworkResourceGroup}
                      required
                    >
                      <input
                        value={localAzureNetworkResourceGroupName}
                        onChange={(e) => setLocalAzureNetworkResourceGroupName(e.target.value)}
                        onBlur={() => updateAzure({ networkResourceGroupName: localAzureNetworkResourceGroupName })}
                        placeholder="Resource group containing the VNet"
                      />
                    </FieldLabelWithInfo>
                    <FieldLabelWithInfo
                      label="Control plane subnet"
                      hint={hints.azureControlPlaneSubnet}
                      required
                    >
                      <input
                        value={localAzureControlPlaneSubnet}
                        onChange={(e) => setLocalAzureControlPlaneSubnet(e.target.value)}
                        onBlur={() => updateAzure({ controlPlaneSubnet: localAzureControlPlaneSubnet })}
                        placeholder="Subnet name for control plane nodes"
                      />
                    </FieldLabelWithInfo>
                    <div className="field-control-stack field-grid-span-full" style={{ gridColumn: "1 / -1" }}>
                      <FieldLabelWithInfo
                        label={canAddNodeSubnet ? "Node subnets" : "Node subnet"}
                        hint={canAddNodeSubnet
                          ? "Introduced in OpenShift " + fieldIntroducedIn("platform.azure.subnets.name", INSTALL_CONFIG) + `. Names of existing subnets within the VNet for compute (worker) nodes. At least one node subnet is required. Multiple node subnets are supported from this minor onward.

**Requirements:**
- Each subnet must exist within the specified VNet
- Subnet names must be unique (no duplicates, and different from control plane subnet)
- At least one node subnet is required

**Example:** worker-subnet-1, worker-subnet-2`
                          : `Name of the existing subnet within the VNet for compute (worker) nodes. Exactly one node subnet is required for OpenShift 4.20.

**Requirements:**
- Must exist within the specified VNet
- Must have sufficient IP addresses for worker nodes
- Must not overlap with control plane subnet name

**Example:** worker-subnet`}
                        required
                      />
                      <div className="list" style={{ marginTop: 6 }}>
                        {nodeSubnetDisplay.map((subnetName, idx) => (
                          <div key={idx} className="list-item" style={{ display: "flex", gap: 8, alignItems: "center" }}>
                            <input
                              value={subnetName}
                              onChange={(e) => updateNodeSubnetAt(idx, e.target.value)}
                              placeholder={`Node subnet name${canAddNodeSubnet ? ` ${idx + 1}` : ""}`}
                              style={{ flex: "1 1 200px", minWidth: 140 }}
                            />
                            {azureNodeSubnets.length > 1 && (
                              <button type="button" className="ghost" onClick={() => removeNodeSubnetAt(idx)} aria-label="Remove node subnet">Remove</button>
                            )}
                          </div>
                        ))}
                        {canAddNodeSubnet && (
                          <button type="button" className="ghost" onClick={addNodeSubnet} style={{ marginTop: 4 }}>Add node subnet</button>
                        )}
                      </div>
                      <div className="field-control-support">
                        {fieldAnnotation("platform.azure.subnets.name", INSTALL_CONFIG).isIntroduced && (
                          <div className="field-helper" data-version-annotation="introduced">New in OpenShift {selectedMinor}: multiple node subnets supported</div>
                        )}
                      </div>
                    </div>
                    {!canAddNodeSubnet && azureNodeSubnets.length > 1 && (
                      <div style={{ gridColumn: "1 / -1" }}>
                        <p className="note warning" style={{ marginTop: 4 }}>
                          OpenShift 4.20 supports only one node subnet. You have {azureNodeSubnets.length} node subnets configured. Remove extras to generate for 4.20. Configurations requiring multiple node subnets must use OpenShift 4.21.
                        </p>
                      </div>
                    )}
                  </div>
                );
              })()}
              <div className="field-grid" style={{ marginTop: showAzureBYOVNet ? 0 : undefined }}>
                {showAzureAllowSharedKeyAccess && (
                <div className="field-control-stack">
                <FieldLabelWithInfo
                  label="Azure Storage shared-key access"
                  hint={"Introduced in OpenShift " + fieldIntroducedIn("platform.azure.allowSharedKeyAccess", INSTALL_CONFIG) + `. Controls whether Azure Storage accounts created during installation allow shared-key access.

**Use installer default (recommended):**
Omits the field; the installer defaults to allowing shared-key access (equivalent to true).

**Allowed:**
Explicitly enables shared-key access on storage accounts.

**Disallowed:**
Disables shared-key access. The installation identity must have appropriate Azure RBAC permissions, including the Storage Blob Data Contributor role where required.

⚠️ Disabling shared-key access without the correct RBAC configuration will cause the installation to fail.`}
                >
                  <select
                    value={platformConfig.azure?.allowSharedKeyAccess === true ? "true" : platformConfig.azure?.allowSharedKeyAccess === false ? "false" : ""}
                    onChange={(e) => {
                      const v = e.target.value;
                      if (v === "true") updateAzure({ allowSharedKeyAccess: true });
                      else if (v === "false") updateAzure({ allowSharedKeyAccess: false });
                      else updateAzure({ allowSharedKeyAccess: undefined });
                    }}
                  >
                    <option value="">Use installer default</option>
                    <option value="true">Allowed</option>
                    <option value="false">Disallowed</option>
                  </select>
                </FieldLabelWithInfo>
                <div className="field-control-support">
                  {fieldAnnotation("platform.azure.allowSharedKeyAccess", INSTALL_CONFIG).isIntroduced && (
                    <div className="field-helper" data-version-annotation="introduced">New in OpenShift {selectedMinor}</div>
                  )}
                  {platformConfig.azure?.allowSharedKeyAccess === false && (
                    <p className="note warning" style={{ marginTop: 4 }}>
                      Disabling shared-key access requires the installation identity to have appropriate Azure RBAC permissions, including Storage Blob Data Contributor where required.
                    </p>
                  )}
                </div>
                </div>
                )}
                <FieldLabelWithInfo
                  label="Publish (optional)"
                  hint={hints.azurePublish}
                >
                  <select
                    value={platformConfig.publish || metaPublish?.default || "External"}
                    onChange={(e) => updatePlatformConfig({ publish: e.target.value })}
                  >
                    <option value="External">External</option>
                    <option value="Internal">Internal</option>
                  </select>
                </FieldLabelWithInfo>
                <FieldLabelWithInfo
                  label="Credentials mode (optional)"
                  hint={hints.azureCredentialsMode}
                >
                  <select
                    value={platformConfig.credentialsMode || ""}
                    onChange={(e) => updatePlatformConfig({ credentialsMode: e.target.value })}
                  >
                    <option value="" disabled>Not set</option>
                    <option value="Mint">Mint</option>
                    <option value="Passthrough">Passthrough</option>
                    <option value="Manual">Manual</option>
                  </select>
                </FieldLabelWithInfo>
              </div>

              <h4 className="platform-specifics-subsection">Machine counts</h4>
              <p className="note subtle" style={{ marginTop: 8, marginBottom: 8 }}>
                Control plane and worker node counts for Azure Government IPI. Azure IPI does not use host inventory; set counts here.
              </p>
              <div className="field-grid">
                <FieldLabelWithInfo
                  label="Control plane replicas"
                  hint={hints.azureControlPlaneReplicas}
                  className="field-short"
                >
                  <input
                    type="number"
                    min={1}
                    max={9}
                    value={platformConfig.controlPlaneReplicas ?? 3}
                    onChange={(e) => {
                      const v = e.target.value === "" ? undefined : Number(e.target.value);
                      updatePlatformConfig({ controlPlaneReplicas: v });
                    }}
                  />
                </FieldLabelWithInfo>
                <FieldLabelWithInfo
                  label="Compute (worker) replicas"
                  hint={hints.azureComputeReplicas}
                  className="field-short"
                >
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={platformConfig.computeReplicas ?? 3}
                    onChange={(e) => {
                      const v = e.target.value === "" ? undefined : Number(e.target.value);
                      updatePlatformConfig({ computeReplicas: v });
                    }}
                  />
                </FieldLabelWithInfo>
              </div>

              <h4 className="platform-specifics-subsection">Default machine platform (optional)</h4>
              <p className="note subtle" style={{ marginTop: 0, marginBottom: 8 }}>
                Default platform-specific configuration applied to all machine pools unless overridden.
              </p>
              <div className="field-grid">
                <FieldLabelWithInfo
                  label="Default availability zones (optional)"
                  hint={hints.azureDefaultAvailabilityZones}
                >
                  <CommaListInput
                    value={platformConfig.azure?.defaultMachinePlatformZones || []}
                    separator=","
                    onCommit={(zones) => updateAzure({ defaultMachinePlatformZones: zones.length > 0 ? zones : undefined })}
                    placeholder="e.g. 1,2,3"
                    style={{ maxWidth: "200px" }}
                  />
                </FieldLabelWithInfo>
                <FieldLabelWithInfo
                  label="Default OS disk size (GB, optional)"
                  hint={hints.azureDefaultOSDiskSize}
                  className="field-short"
                >
                  <input
                    type="number"
                    min={16}
                    max={4095}
                    value={platformConfig.azure?.defaultMachinePlatformOsDiskSizeGB || ""}
                    onChange={(e) => {
                      const v = e.target.value === "" ? undefined : Number(e.target.value);
                      updateAzure({ defaultMachinePlatformOsDiskSizeGB: v });
                    }}
                    placeholder="Default: 128"
                  />
                </FieldLabelWithInfo>
              </div>
            </div>
          </section>
        )}

        {showIbmCloudSection && (
          <section className="card">
            <div className="card-header">
              <h3 className="card-title">IBM Cloud IPI</h3>
              <div className="card-subtitle">Placement, VPC path, endpoint overrides, and encryption settings for IBM Cloud installer-provisioned infrastructure.</div>
            </div>
            <div className="card-body">
              <h4 className="platform-specifics-subsection">Placement</h4>
              <div className="field-grid" style={{ marginTop: 8, marginBottom: 16 }}>
                <FieldLabelWithInfo
                  label="Region"
                  hint={`${metaIbmRegion?.description ? `${metaIbmRegion.description} ` : ""}IBM Cloud region where the OpenShift cluster will be deployed. This determines which IBM Cloud datacenters host your cluster infrastructure (VMs, storage, load balancers, networks).

**Important:** The region you choose must match the location of your existing VPC and subnets (if using existing VPC mode), and must contain sufficient capacity for your chosen instance types.

**Common regions:**
• 'us-east' (Washington DC)
• 'us-south' (Dallas)
• 'eu-de' (Frankfurt)
• 'eu-gb' (London)
• 'jp-tok' (Tokyo)
• 'au-syd' (Sydney)
• 'ca-tor' (Toronto)
• 'jp-osa' (Osaka)
• 'br-sao' (Sao Paulo)

Each region is completely independent with separate API endpoints, resource namespaces, and billing.

**Why it matters:** Region choice impacts latency to end users, data residency compliance (GDPR, data sovereignty), disaster recovery planning, and cost (some regions have different pricing). For disconnected/airgap installations, the region must have network connectivity to your mirror registry and any required external services. The region also determines which availability zones (AZs) are available for multi-zone high-availability deployments - most IBM Cloud regions have 2-3 AZs.

**Cannot be changed:** The region is permanently set at installation time - you cannot migrate a cluster to a different region without rebuilding it entirely.

**Example:** 'us-east' for a US East Coast deployment. You can find available regions and their status via IBM Cloud CLI: 'ibmcloud regions' or in the IBM Cloud console → Locations.`}
                  required={metaIbmRegion?.required || isRequiredInstall("platform.ibmcloud.region")}
                >
                  <input
                    value={localIbmRegion}
                    onChange={(e) => setLocalIbmRegion(e.target.value)}
                    onBlur={() => updateIbmCloud({ region: localIbmRegion })}
                    placeholder="e.g. us-east"
                    style={{ maxWidth: "280px" }}
                  />
                </FieldLabelWithInfo>
                <FieldLabelWithInfo
                  label="Resource group name (optional)"
                  hint={`${metaIbmResourceGroupName?.description ? `${metaIbmResourceGroupName.description} ` : ""}Name of the IBM Cloud resource group where cluster-managed infrastructure will be created (VMs, load balancers, security groups, public IPs, etc.). Leave blank to use your IBM Cloud account's default resource group.

**What is a resource group:** In IBM Cloud, resource groups are logical containers for organizing and managing related resources. They control access (IAM policies), billing (cost tracking by group), and quota management.

**Why specify one:** Using a dedicated resource group for your OpenShift cluster makes it easier to track costs (all cluster expenses in one group), apply consistent IAM permissions (grant team access to the group), and manage lifecycle (delete the entire cluster by removing the resource group).

**Important:** This is DIFFERENT from 'Network resource group name' (which holds existing VPC/subnets in Existing VPC mode). If both fields are set to the same value, it means your VPC and cluster resources live in the same resource group - this is fine for smaller setups. Larger organizations often separate network resources (VPCs, subnets, transit gateways) into a centralized 'network-rg' and individual cluster resources into per-cluster groups like 'ocp-prod-cluster-rg'.

**Permissions:** The IBM Cloud API key or service ID used for installation must have Editor or Administrator role on this resource group to create cluster infrastructure.

**Example:** 'ocp-prod-cluster-rg' or 'openshift-dev-useast'. If left blank, the installer uses the account's default resource group (typically named 'Default'). You can find existing resource groups via IBM Cloud CLI: 'ibmcloud resource groups' or in the console → Manage → Account → Resource groups.`}
                >
                  <input
                    value={localIbmResourceGroupName}
                    onChange={(e) => setLocalIbmResourceGroupName(e.target.value)}
                    onBlur={() => updateIbmCloud({ resourceGroupName: localIbmResourceGroupName })}
                    placeholder="cluster-resource-group"
                    style={{ maxWidth: "400px" }}
                  />
                </FieldLabelWithInfo>
                <FieldLabelWithInfo
                  label="Instance type (optional)"
                  hint={`${metaIbmType?.description ? `${metaIbmType.description} ` : ""}IBM Cloud Virtual Server Instance (VSI) profile to use for cluster nodes (both control plane and compute unless overridden in Machine Pools). A VSI profile defines the CPU/memory configuration for each VM. Leave blank to use OpenShift installer defaults (typically bx2-4x16 for control plane, bx2-4x16 for workers).

**Profile format:** Profiles follow the pattern <family>-<vcpu>x<memory_gb>. Examples: 'bx2-4x16' (Balanced 2nd gen, 4 vCPUs, 16GB RAM), 'bx2-8x32' (8 vCPUs, 32GB RAM), 'cx2-4x8' (Compute 2nd gen, 4 vCPUs, 8GB RAM - higher CPU:memory ratio), 'mx2-8x64' (Memory 2nd gen, 8 vCPUs, 64GB RAM - memory-optimized).

**Important:** For production control plane nodes, use at least 4 vCPUs and 16GB RAM - etcd, API server, and controllers are CPU/memory intensive. 'bx2-8x32' or larger recommended for clusters with 100+ nodes or many operators. For worker nodes, size based on workload - 'bx2-4x16' for general apps, 'cx2-8x16' for compute-heavy workloads, 'mx2-8x64' for memory-intensive apps (databases, caching).

**Cost:** Larger profiles cost more per hour - balance capacity needs against IBM Cloud pricing.

**Availability:** Not all profiles are available in all regions/zones - verify availability via 'ibmcloud is instance-profiles' CLI command or IBM Cloud console. The installer validates profile availability during preflight.

**Example:** 'bx2-8x32' for production control plane. You can override this default per-pool in the Machine Pools section if different node types need different sizing.`}
                >
                  <input
                    value={localIbmType}
                    onChange={(e) => setLocalIbmType(e.target.value)}
                    onBlur={() => updateIbmCloud({ type: localIbmType })}
                    placeholder="e.g. bx2-8x32"
                    style={{ maxWidth: "280px" }}
                  />
                </FieldLabelWithInfo>
              </div>

              <h4 className="platform-specifics-subsection">VPC path</h4>
              <div className="field-grid" style={{ marginTop: 8, marginBottom: 12 }}>
                <FieldLabelWithInfo
                  label="VPC deployment mode"
                  hint={hints.ibmCloudVpcDeploymentMode}
                >
                  <select
                    value={ibmVpcMode}
                    onChange={(e) => updateIbmCloud({ vpcMode: e.target.value })}
                    style={{ maxWidth: "320px" }}
                  >
                    <option value="existing-vpc">Existing VPC and subnets</option>
                    <option value="installer-managed">Installer-managed VPC</option>
                  </select>
                </FieldLabelWithInfo>
              </div>
              <p className="note subtle" style={{ marginTop: 0, marginBottom: 8 }}>
                VPC fields below expect IBM Cloud resource names in the selected region. They are not CIDR values from the Networking tab.
              </p>
              {isIbmExistingVpcMode ? (
                <div className="field-grid" style={{ marginBottom: 16 }}>
                <FieldLabelWithInfo
                  label="Network resource group name"
                  hint={`${metaIbmNetworkResourceGroupName?.description ? `${metaIbmNetworkResourceGroupName.description} ` : ""}Name of the IBM Cloud resource group that contains your existing VPC, subnets, and related network resources (security groups, public gateways, etc.). REQUIRED when using 'Existing VPC and subnets' mode.

**What this does:** The installer needs to know where to find your pre-created VPC and subnets so it can attach cluster VMs to the correct networks. In IBM Cloud, resources belong to resource groups - this field tells the installer which group holds your networking infrastructure.

**Important:** This is typically DIFFERENT from 'Resource group name' (which holds cluster-managed resources like VMs and load balancers). Many organizations use a centralized 'network-rg' for VPCs shared across multiple clusters, and separate per-cluster resource groups like 'ocp-prod-rg' for cluster-specific infrastructure. However, you CAN use the same resource group for both if your network and compute resources are co-located.

**Prerequisites:**
1. The resource group must already exist
2. The VPC and subnets specified in the fields below must exist within this resource group in the selected region
3. The IBM Cloud API key or service ID used for installation must have Viewer or Editor role on this resource group to read VPC/subnet details and attach VMs

**Example:** 'shared-network-rg' if you have a centralized network team, or 'ocp-prod-rg' if network and cluster resources are in the same group. You can find existing resource groups and their contents via 'ibmcloud resource groups' and 'ibmcloud is vpcs --resource-group-name <name>'.`}
                  required={true}
                >
                  <input
                    value={localIbmNetworkResourceGroupName}
                    onChange={(e) => setLocalIbmNetworkResourceGroupName(e.target.value)}
                    onBlur={() => updateIbmCloud({ networkResourceGroupName: localIbmNetworkResourceGroupName })}
                    placeholder="existing-network-rg"
                    style={{ maxWidth: "400px" }}
                  />
                </FieldLabelWithInfo>
                <FieldLabelWithInfo
                  label="VPC name"
                  hint={`${metaIbmVpcName?.description ? `${metaIbmVpcName.description} ` : ""}Name of the existing IBM Cloud VPC (Virtual Private Cloud) where cluster nodes will be deployed. REQUIRED when using 'Existing VPC and subnets' mode.

**What is a VPC:** A VPC is an isolated private network within IBM Cloud where you create subnets, VMs, load balancers, and security groups. It provides network isolation (resources in one VPC cannot communicate with another VPC unless explicitly connected via transit gateways or VPN).

**Important:** The VPC must ALREADY EXIST in the selected region within the 'Network resource group name' you specified above. The installer will NOT create the VPC - it only reads VPC details to attach cluster VMs to the correct subnets.

**Prerequisites before install:**
1. VPC created in the same region as your cluster
2. VPC must have subnets with available IP addresses (one subnet per availability zone minimum - typically 3 subnets for HA)
3. VPC must have DNS resolution enabled (default)
4. For External publish mode, VPC needs a public gateway attached to subnets for outbound internet access (downloading images, reaching Red Hat registries in connected mode)
5. For disconnected/airgap, VPC subnets must have routes to your mirror registry and any required internal services

**Networking:** The VPC's IP address range (CIDR) is independent of the Networking tab's Machine/Service/Cluster CIDRs - those are for internal OpenShift networking (pod/service IPs). The VPC subnets you specify in 'Control plane subnets' and 'Compute subnets' fields below are where the VMs' primary interfaces get IPs.

**Example:** 'prod-vpc-us-east' or 'openshift-network-vpc'. You can find existing VPCs via 'ibmcloud is vpcs --resource-group-name <rg-name>' or in the IBM Cloud console → VPC Infrastructure → VPCs.`}
                  required={true}
                >
                  <input
                    value={localIbmVpcName}
                    onChange={(e) => setLocalIbmVpcName(e.target.value)}
                    onBlur={() => updateIbmCloud({ vpcName: localIbmVpcName })}
                    placeholder="existing-vpc-name"
                    style={{ maxWidth: "400px" }}
                  />
                </FieldLabelWithInfo>
                <FieldLabelWithInfo
                  label="Control plane subnets"
                  hint={`${metaIbmControlPlaneSubnets?.description ? `${metaIbmControlPlaneSubnets.description} ` : ""}Comma-separated list of existing subnet names within the VPC where control plane nodes (master nodes) will be deployed. REQUIRED when using 'Existing VPC and subnets' mode.

**What this does:** Each control plane node gets a primary network interface attached to one of these subnets - the VM's IP address comes from the subnet's CIDR range.

**High availability:** For production clusters, specify multiple subnets across different availability zones (AZs) to ensure control plane survives AZ failures. Example: 'cp-subnet-zone1,cp-subnet-zone2,cp-subnet-zone3' for 3-zone HA (each control plane node lands in a different zone/subnet).

**Important:** These subnet names must be exact matches (case-sensitive) to subnet names that ALREADY EXIST in the VPC you specified above. You can list existing subnets via 'ibmcloud is subnets --vpc-name <vpc-name>' or in IBM Cloud console → VPC Infrastructure → Subnets.

**Requirements:**
1. Subnets must exist in the same VPC and region
2. Subnets should have available IP addresses (at least 1 IP per control plane node - typically 3 IPs total for a 3-node HA cluster, but plan for 5-10 IPs to account for upgrades/replacements)
3. Subnets must allow inbound traffic on ports 6443 (API server), 2379-2380 (etcd), 10250-10259 (kubelet/controllers) from worker subnets
4. For External publish mode, control plane subnets need outbound internet access via public gateway or NAT (for downloading images, reaching Red Hat in connected mode)
5. For disconnected/airgap, subnets must route to mirror registry and required internal services

**Format:** Subnet names separated by commas with no spaces. These are IBM Cloud subnet resource names, NOT CIDR ranges (CIDRs are defined when you created the subnets).

**Example:** 'ocp-cp-us-east-1,ocp-cp-us-east-2,ocp-cp-us-east-3'`}
                  required={true}
                >
                  <input
                    value={localIbmControlPlaneSubnets}
                    onChange={(e) => setLocalIbmControlPlaneSubnets(e.target.value)}
                    onBlur={() => updateIbmCloud({ controlPlaneSubnets: localIbmControlPlaneSubnets })}
                    placeholder="cp-subnet-a,cp-subnet-b,cp-subnet-c"
                    style={{ maxWidth: "400px" }}
                  />
                </FieldLabelWithInfo>
                <FieldLabelWithInfo
                  label="Compute subnets"
                  hint={`${metaIbmComputeSubnets?.description ? `${metaIbmComputeSubnets.description} ` : ""}Comma-separated list of existing subnet names within the VPC where worker nodes (compute nodes) will be deployed. REQUIRED when using 'Existing VPC and subnets' mode.

**What this does:** Each worker node gets a primary network interface attached to one of these subnets - the VM's IP address comes from the subnet's CIDR range. Worker nodes run your application pods and handle ingress traffic.

**High availability:** For production clusters, specify multiple subnets across different availability zones (AZs) to ensure workloads survive AZ failures. Example: 'worker-subnet-zone1,worker-subnet-zone2,worker-subnet-zone3' for 3-zone HA. As the cluster scales (adding more workers), new nodes are distributed across these subnets.

**Important:** These subnet names must be exact matches (case-sensitive) to subnet names that ALREADY EXIST in the VPC you specified above. You can list existing subnets via 'ibmcloud is subnets --vpc-name <vpc-name>' or in IBM Cloud console → VPC Infrastructure → Subnets.

**Requirements:**
1. Subnets must exist in the same VPC and region
2. Subnets should have MORE available IP addresses than control plane subnets - plan for growth (50-100+ IPs per subnet for clusters that will scale to 50+ workers)
3. Subnets must allow inbound traffic on port 10250 (kubelet) from control plane, and application-specific ports for ingress
4. Subnets must have outbound connectivity to control plane subnets (ports 6443, 2379-2380, 10250-10259)
5. For External publish mode with LoadBalancer services, subnets need internet connectivity via public gateway
6. For disconnected/airgap, subnets must route to mirror registry and internal services

**Can they be the same as control plane subnets?** Yes, you can use the same subnet names for both control plane and compute if you want all nodes on the same subnets - this simplifies networking but reduces isolation between control plane and workload traffic. Many setups separate them for security/performance isolation.

**Format:** Subnet names separated by commas with no spaces. These are IBM Cloud subnet resource names, NOT CIDR ranges.

**Example:** 'ocp-worker-us-east-1,ocp-worker-us-east-2,ocp-worker-us-east-3'`}
                  required={true}
                >
                  <input
                    value={localIbmComputeSubnets}
                    onChange={(e) => setLocalIbmComputeSubnets(e.target.value)}
                    onBlur={() => updateIbmCloud({ computeSubnets: localIbmComputeSubnets })}
                    placeholder="compute-subnet-a,compute-subnet-b,compute-subnet-c"
                    style={{ maxWidth: "400px" }}
                  />
                </FieldLabelWithInfo>
                </div>
              ) : (
                <p className="note subtle" style={{ marginTop: 0, marginBottom: 16 }}>
                  Installer-managed VPC selected. Existing-VPC-only fields are hidden and omitted from generated output.
                </p>
              )}

              <h4 className="platform-specifics-subsection">Dedicated hosts (optional)</h4>
              <p className="note subtle" style={{ marginTop: 0, marginBottom: 8 }}>
                Choose one path: set a dedicated host profile to create/use a profile-based host, or set an existing dedicated host name. Do not set both.
              </p>
              <div className="field-grid" style={{ marginTop: 8, marginBottom: 16 }}>
                <FieldLabelWithInfo
                  label="Dedicated host profile (optional)"
                  hint={`${metaIbmDedicatedHostsProfile?.description ? `${metaIbmDedicatedHostsProfile.description} ` : ""}IBM Cloud dedicated host profile to use when cluster VMs must run on single-tenant physical servers instead of shared multi-tenant infrastructure. Leave blank to use standard shared virtual servers (default, most common).

**What is a dedicated host:** A dedicated host is a single-tenant physical server in IBM Cloud where only your VMs run - no other customers' workloads share the hardware. Dedicated hosts provide physical isolation for compliance, licensing, or performance reasons.

**Why use dedicated hosts:**
1. Compliance requirements mandate physical isolation (e.g., PCI-DSS Level 1, HIPAA, government regulations)
2. Software licensing is per-physical-host rather than per-VM (e.g., some database licenses - running on dedicated hosts can reduce costs)
3. Performance isolation - no 'noisy neighbor' effect from other tenants
4. Security requirements prohibit multi-tenancy

**Profile format:** Dedicated host profiles define the physical server specs (CPU family, core count, memory). Examples: 'cx2-host-152x304' (152 vCPUs, 304 GB RAM, Compute family), 'bx2-host-100x200' (100 vCPUs, 200 GB RAM, Balanced family), 'mx2-host-100x800' (100 vCPUs, 800 GB RAM, Memory family). The profile determines how many VMs you can fit on the host.

**How it works:**
1. Specify a profile here - IBM Cloud creates or assigns a dedicated host with that profile
2. All cluster VMs (control plane + workers) are placed on dedicated hosts with this profile
3. The installer automatically provisions hosts as needed for your cluster size

**Important:** Dedicated hosts are SIGNIFICANTLY more expensive than shared VMs - you pay for the entire physical server even if you only use a portion of its capacity. Only use dedicated hosts when you have specific compliance, licensing, or isolation requirements. You cannot mix dedicated hosts and shared VMs in the same cluster via install-config (requires post-install MachineSet customization).

**Choose one:** Set either 'Dedicated host profile' (to create new dedicated hosts) OR 'Dedicated host name' (to use a specific pre-existing dedicated host), NOT both.

**Example:** 'bx2-host-100x200' for balanced workloads, 'cx2-host-152x304' for compute-intensive clusters. Available profiles vary by region - verify via 'ibmcloud is dedicated-host-profiles' CLI command or IBM Cloud console.`}
                >
                  <input
                    value={localIbmDedicatedHostsProfile}
                    onChange={(e) => setLocalIbmDedicatedHostsProfile(e.target.value)}
                    onBlur={handleIbmDedicatedHostsProfileBlur}
                    placeholder="e.g. cx2-host-152x304"
                    style={{ maxWidth: "280px" }}
                  />
                </FieldLabelWithInfo>
                <FieldLabelWithInfo
                  label="Dedicated host name (optional)"
                  hint={`${metaIbmDedicatedHostsName?.description ? `${metaIbmDedicatedHostsName.description} ` : ""}Name of a specific pre-existing IBM Cloud dedicated host where cluster VMs should be placed. Leave blank to let the installer create new dedicated hosts automatically (via 'Dedicated host profile' above) or to use standard shared virtual servers.

**What is this:** If you already have a dedicated host provisioned in IBM Cloud and want to place OpenShift cluster VMs on that specific host, enter its name here. This is useful when you want to maximize utilization of existing dedicated host capacity or when you have pre-allocated dedicated hosts for specific projects.

**When to use:**
1. You have an existing dedicated host with available capacity (unused vCPUs and memory) that you want to use for OpenShift
2. Your organization has pre-provisioned dedicated hosts for compliance/licensing and you want to place this cluster on a specific one
3. You want precise control over which physical server hosts your cluster (vs letting the installer auto-provision)

**How to find the host name:** In IBM Cloud console → VPC Infrastructure → Dedicated hosts → select your host → copy the 'Name' field. Or via CLI: 'ibmcloud is dedicated-hosts' to list all dedicated hosts in your account. Example names: 'my-dedicated-host-1', 'prod-ocp-host', 'dedicated-host-useast'.

**Important requirements:**
1. The dedicated host must ALREADY EXIST in the same VPC region as your cluster
2. The host must have SUFFICIENT REMAINING CAPACITY for all cluster VMs (control plane + workers). Check the host's used vs available vCPUs and memory before installation
3. All cluster VMs will attempt to fit on this single host - if capacity is exceeded, installation will fail. For multi-host deployments or auto-provisioning, use 'Dedicated host profile' instead
4. The dedicated host must be in the same resource group as your cluster (or you need cross-resource-group permissions)

**Choose one:** Set either 'Dedicated host name' (to use a specific pre-existing host) OR 'Dedicated host profile' (to create new hosts), NOT both. If you set a dedicated host name, the installer places ALL cluster VMs on that one host (assuming capacity allows).

**Example:** 'my-existing-dedicated-host' (must match exact name in IBM Cloud).`}
                >
                  <input
                    value={localIbmDedicatedHostsName}
                    onChange={(e) => setLocalIbmDedicatedHostsName(e.target.value)}
                    onBlur={handleIbmDedicatedHostsNameBlur}
                    placeholder="existing-dedicated-host"
                    style={{ maxWidth: "400px" }}
                  />
                </FieldLabelWithInfo>
              </div>

              <h4 className="platform-specifics-subsection">Service endpoint overrides (optional)</h4>
              <div className="field-grid" style={{ marginTop: 8, marginBottom: 16 }}>
                <FieldLabelWithInfo
                  label="Service endpoints (optional)"
                  hint={`${metaIbmServiceEndpoints?.description ? `${metaIbmServiceEndpoints.description} ` : ""}Override IBM Cloud service API endpoints when the default public endpoints are unreachable from your cluster network (e.g., for private/disconnected/restricted clusters). Leave blank to use IBM Cloud's default public endpoints.

**When to use:** Set custom endpoints when:
1. Your cluster has no outbound internet access (disconnected/airgap)
2. Your VPC uses private service endpoints only (no public connectivity)
3. Corporate policies require routing cloud API calls through specific proxy/gateway URLs
4. You are using IBM Cloud Direct Link or VPN and must access IBM services via private network paths

**Format:** One NAME=URL pair per line, where NAME is the IBM Cloud service name (uppercase) and URL is the service endpoint. Common services that may need overrides: IAM (identity/authentication), VPC (networking), Resource Controller (resource management), COS (object storage), CIS (cloud internet services).

**Example overrides for private endpoints in us-east region:**
• IAM=https://private.us-east.iam.cloud.ibm.com
• VPC=https://us-east.private.iaas.cloud.ibm.com/v1
• ResourceController=https://private.us-east.resource-controller.cloud.ibm.com

**Important:** The URLs must be reachable from your cluster nodes - verify network connectivity before installation. For disconnected clusters, you may need to configure DNS resolution and routing for these private endpoints. The installer and cluster operators use these endpoints for API calls during and after installation. If endpoints are misconfigured, installation will fail or post-install operations (creating load balancers, persistent volumes) will break. You can find service endpoint URLs in IBM Cloud documentation or via 'ibmcloud catalog service <service-name>' CLI command. Only override endpoints you actually need - unnecessary overrides can complicate troubleshooting. Most connected clusters should leave this blank.`}
                  className="platform-specifics-field-full"
                >
                  <textarea
                    value={localIbmServiceEndpoints}
                    onChange={(e) => setLocalIbmServiceEndpoints(e.target.value)}
                    onBlur={() => updateIbmCloud({ serviceEndpoints: localIbmServiceEndpoints })}
                    rows={5}
                    placeholder={"IAM=https://private.us-east.iam.cloud.ibm.com\nVPC=https://us-east.private.iaas.cloud.ibm.com/v1"}
                  />
                </FieldLabelWithInfo>
              </div>

              <h4 className="platform-specifics-subsection">Boot volume encryption (optional)</h4>
              <div className="field-grid" style={{ marginTop: 8, marginBottom: 16 }}>
                <FieldLabelWithInfo
                  label="Boot volume encryption key (all machine pools, optional)"
                  hint={`${metaIbmDefaultMachineBootVolumeKey?.description ? `${metaIbmDefaultMachineBootVolumeKey.description} ` : ""}IBM Key Protect or Hyper Protect Crypto Services root key CRN (Cloud Resource Name) to use for encrypting boot volumes (OS disks) of ALL cluster nodes (both control plane and compute) with a single cluster-wide key. Leave blank to use default IBM Cloud encryption (volumes are still encrypted, but with IBM-managed keys, not customer-managed).

**Why use customer-managed keys:** Many compliance frameworks (PCI-DSS, HIPAA, FedRAMP) require customer-controlled encryption keys with audit trails. Key Protect/HPCS give you full control over key lifecycle (rotation, revocation, access policies) and provide cryptographic proof of data protection.

**What is a root key:** A root key is a master encryption key stored in Key Protect or HPCS that wraps (encrypts) the actual data encryption keys used by boot volumes. You create root keys in Key Protect/HPCS, grant IBM Cloud Block Storage service authorization to use them, then reference them here via CRN.

**CRN format:** Starts with 'crn:v1:bluemix:public:' followed by service (kms for Key Protect, hs-crypto for HPCS), region, account ID, and key ID.

**Important requirements:**
1. The root key must ALREADY EXIST in Key Protect/HPCS before installation
2. The key must be in the same region as your cluster
3. You must grant 'Reader' service-to-service authorization from IBM Cloud Block Storage to your Key Protect/HPCS instance
4. If the key is later deleted or access revoked, nodes cannot boot - plan key lifecycle carefully

**Precedence:** This is a cluster-wide default that applies to all machine pools UNLESS you override it with per-pool keys in 'Boot volume encryption key (control plane)' or 'Boot volume encryption key (compute)' below.

**Example:** 'crn:v1:bluemix:public:kms:us-east:a/1234567890abcdef:key-instance-id:key-id'. You can find root key CRNs in IBM Cloud console → Key Protect/HPCS → Keys → Actions → Show CRN, or via CLI: 'ibmcloud kp keys'.`}
                >
                  <input
                    value={localIbmDefaultMachineBootVolumeEncryptionKey}
                    onChange={(e) => setLocalIbmDefaultMachineBootVolumeEncryptionKey(e.target.value)}
                    onBlur={() => updateIbmCloud({ defaultMachineBootVolumeEncryptionKey: localIbmDefaultMachineBootVolumeEncryptionKey })}
                    placeholder="crn:v1:bluemix:public:kms:..."
                    style={{ maxWidth: "400px" }}
                  />
                </FieldLabelWithInfo>
                <FieldLabelWithInfo
                  label="Boot volume encryption key (control plane, optional)"
                  hint={`${metaIbmControlPlaneBootVolumeKey?.description ? `${metaIbmControlPlaneBootVolumeKey.description} ` : ""}Optional IBM Key Protect or HPCS root key CRN to use specifically for control plane (master) node boot volumes, overriding the cluster-wide default set above. Leave blank to use the cluster-wide default key (or IBM-managed encryption if no default is set).

**When to use:** Set a separate control plane key when:
1. Compliance requires different key access policies for control plane vs. workload infrastructure
2. You want to isolate key permissions (e.g., platform team manages control plane keys, app teams manage worker keys)
3. Regulatory separation mandates control plane data be encrypted with keys from a different HPCS instance or region
4. You need independent key rotation schedules for control plane vs. compute

**Important:** The root key must meet the same requirements as the cluster-wide default: exist before installation, be in the same region, have Block Storage authorization, and follow the CRN format 'crn:v1:bluemix:public:kms:region:account:instance:key-id'.

**Precedence:** This field takes priority over 'Boot volume encryption key (all machine pools)' for control plane nodes only. If both are set, control plane uses this key, workers use the cluster-wide default (unless 'Boot volume encryption key (compute)' is also set). If this is blank, control plane falls back to the cluster-wide default.

**Example use case:** High-security cluster where control plane uses HPCS (higher security/compliance tier) while workers use standard Key Protect (cost-effective for less-sensitive workload nodes).`}
                >
                  <input
                    value={localIbmControlPlaneBootVolumeEncryptionKey}
                    onChange={(e) => setLocalIbmControlPlaneBootVolumeEncryptionKey(e.target.value)}
                    onBlur={() => updateIbmCloud({ controlPlaneBootVolumeEncryptionKey: localIbmControlPlaneBootVolumeEncryptionKey })}
                    placeholder="crn:v1:bluemix:public:kms:..."
                    style={{ maxWidth: "400px" }}
                  />
                </FieldLabelWithInfo>
                <FieldLabelWithInfo
                  label="Boot volume encryption key (compute, optional)"
                  hint={`${metaIbmComputeBootVolumeKey?.description ? `${metaIbmComputeBootVolumeKey.description} ` : ""}Optional IBM Key Protect or HPCS root key CRN to use specifically for compute (worker) node boot volumes, overriding the cluster-wide default set above. Leave blank to use the cluster-wide default key (or IBM-managed encryption if no default is set).

**When to use:** Set a separate compute key when:
1. Workload compliance requirements differ from infrastructure compliance (e.g., PCI workloads need dedicated encryption keys)
2. You want to delegate worker key management to application teams while platform team controls control plane keys
3. Cost optimization - use lower-cost Key Protect for workers while control plane uses premium HPCS
4. Multi-tenancy isolation - different worker pools for different tenants/apps might need separate keys (though this field sets a default for ALL workers - per-pool keys require post-install MachineSet customization)

**Important:** The root key must meet the same requirements as the cluster-wide default: exist before installation, be in the same region, have Block Storage authorization, and follow the CRN format 'crn:v1:bluemix:public:kms:region:account:instance:key-id'.

**Precedence:** This field takes priority over 'Boot volume encryption key (all machine pools)' for worker nodes only. If all three fields are set, control plane uses the control plane key, workers use this compute key, and the cluster-wide default is unused (but still a good fallback). If this is blank, workers fall back to the cluster-wide default.

**Example use case:** General-purpose cluster where compute nodes use standard Key Protect (cost-effective for ephemeral worker VMs) while control plane uses HPCS (critical infrastructure with higher security/auditability requirements).`}
                >
                  <input
                    value={localIbmComputeBootVolumeEncryptionKey}
                    onChange={(e) => setLocalIbmComputeBootVolumeEncryptionKey(e.target.value)}
                    onBlur={() => updateIbmCloud({ computeBootVolumeEncryptionKey: localIbmComputeBootVolumeEncryptionKey })}
                    placeholder="crn:v1:bluemix:public:kms:..."
                    style={{ maxWidth: "400px" }}
                  />
                </FieldLabelWithInfo>
              </div>

              <h4 className="platform-specifics-subsection">Publishing and credentials</h4>
              <div className="field-grid">
                <FieldLabelWithInfo
                  label="Publish (optional)"
                  hint={hints.ibmCloudPublish}
                >
                  <select
                    value={platformConfig.publish || metaPublish?.default || "External"}
                    onChange={(e) => updatePlatformConfig({ publish: e.target.value })}
                    style={{ maxWidth: "280px" }}
                  >
                    <option value="External">External</option>
                    <option value="Internal">Internal</option>
                  </select>
                </FieldLabelWithInfo>
              </div>

              <h4 className="platform-specifics-subsection">Machine counts</h4>
              <p className="note subtle" style={{ marginTop: 0, marginBottom: 8 }}>
                Control plane and worker node counts for IBM Cloud IPI. IBM Cloud IPI does not use host inventory; set counts here.
              </p>
              <div className="field-grid">
                <FieldLabelWithInfo
                  label="Control plane replicas"
                  hint={hints.ibmCloudControlPlaneReplicas}
                  className="field-short"
                >
                  <input
                    type="number"
                    min={1}
                    max={9}
                    value={platformConfig.controlPlaneReplicas ?? 3}
                    onChange={(e) => {
                      const v = e.target.value === "" ? undefined : Number(e.target.value);
                      updatePlatformConfig({ controlPlaneReplicas: v });
                    }}
                  />
                </FieldLabelWithInfo>
                <FieldLabelWithInfo
                  label="Compute (worker) replicas"
                  hint={hints.ibmCloudComputeReplicas}
                  className="field-short"
                >
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={platformConfig.computeReplicas ?? 3}
                    onChange={(e) => {
                      const v = e.target.value === "" ? undefined : Number(e.target.value);
                      updatePlatformConfig({ computeReplicas: v });
                    }}
                  />
                </FieldLabelWithInfo>
              </div>

              <h4 className="platform-specifics-subsection">Default machine platform (optional)</h4>
              <p className="note subtle" style={{ marginTop: 0, marginBottom: 8 }}>
                Default platform-specific configuration applied to all machine pools unless overridden.
              </p>
              <div className="field-grid">
                <FieldLabelWithInfo
                  label="Default instance profile (optional)"
                  hint={hints.ibmCloudDefaultInstanceProfile}
                >
                  <input
                    value={platformConfig.ibmcloud?.defaultMachinePlatformProfile || ""}
                    onChange={(e) => updateIbmCloud({ defaultMachinePlatformProfile: e.target.value || undefined })}
                    placeholder="e.g. bx2-4x16"
                    style={{ maxWidth: "250px" }}
                  />
                </FieldLabelWithInfo>
                <FieldLabelWithInfo
                  label="Default availability zones (optional)"
                  hint={hints.ibmCloudDefaultAvailabilityZones}
                >
                  <CommaListInput
                    value={platformConfig.ibmcloud?.defaultMachinePlatformZones || []}
                    separator=","
                    onCommit={(zones) => updateIbmCloud({ defaultMachinePlatformZones: zones.length > 0 ? zones : undefined })}
                    placeholder="e.g. us-east-1,us-east-2,us-east-3"
                    style={{ maxWidth: "400px" }}
                  />
                </FieldLabelWithInfo>
              </div>

              <p className="note subtle" style={{ marginTop: 8, marginBottom: 0 }}>
                Credentials mode is fixed to <code>Manual</code> for IBM Cloud IPI and is emitted automatically in generated assets.
              </p>
            </div>
          </section>
        )}

        {showNutanixIpiSection && (
          <section className="card">
            <div className="card-header">
              <h3 className="card-title">Nutanix IPI</h3>
              <div className="card-subtitle">Prism Central connection, credentials, infrastructure, and cluster topology for installer-provisioned infrastructure.</div>
            </div>
            <div className="card-body">
              {/* Group A — Prism Central connection */}
              <h4 className="platform-specifics-subsection">Prism Central connection</h4>
              <div className="field-grid" style={{ marginTop: 8, marginBottom: 16 }}>
                <FieldLabelWithInfo
                  label="Endpoint (FQDN or IP)"
                  hint={"Fully qualified domain name (FQDN) or IP address of your Nutanix Prism Central instance. Prism Central is the centralized management interface for Nutanix clusters that the OpenShift installer uses to provision VMs, configure networking, and manage cluster infrastructure.\n\n**What is Prism Central:** Prism Central (PC) is Nutanix's multi-cluster management platform that sits above one or more Prism Element (PE) clusters. It provides unified management, monitoring, and automation across your Nutanix infrastructure. The installer communicates with Prism Central's REST API to create and configure OpenShift VMs.\n\n**FQDN vs IP:** You can use either a fully qualified domain name (e.g., 'prism.example.com', 'pc.nutanix.internal') or an IPv4 address (e.g., '192.168.1.50'). FQDN is recommended for production - it's more maintainable if the IP changes, and supports TLS certificate validation better.\n\n**Requirements:**\n1. The endpoint must be reachable from the network where you run openshift-install (for disconnected installs, this means routable within your private network)\n2. The Prism Central instance must be running and accessible on the API port (default 9440, see 'Port' field below)\n3. For TLS/HTTPS (default), ensure the TLS certificate is valid or you have proper certificate trust configured (Prism Central uses self-signed certs by default - you may need to import the CA cert into your trust store)\n4. The credentials you provide below must have admin-level permissions in Prism Central to create VMs, networks, and storage\n\n**Version compatibility:** Ensure your Prism Central version is compatible with the OpenShift version you're installing - consult OpenShift documentation for the support matrix. Typically Prism Central 2020.9+ is required for OpenShift 4.9+, and newer OpenShift versions may require newer PC versions.\n\n**Example:** 'prism-central.example.com' or '10.50.100.20'."}
                  required={metaNutanixEndpoint?.required || isRequiredInstall("platform.nutanix.prismCentral.endpoint.address")}
                  style={{ maxWidth: "400px" }}
                >
                  <input
                    value={localNutanixEndpoint}
                    onChange={(e) => setLocalNutanixEndpoint(e.target.value)}
                    onBlur={() => updateNutanix({ endpoint: localNutanixEndpoint })}
                    placeholder="prism.example.com"
                  />
                </FieldLabelWithInfo>
                <FieldLabelWithInfo
                  label="Port (optional; default 9440)"
                  hint={"TCP port number for the Prism Central REST API. Leave blank to use the default port 9440 (standard Prism Central HTTPS port).\n\n**What is this:** Prism Central's management API listens on a specific TCP port for HTTPS connections. The OpenShift installer connects to this port to execute API calls for VM provisioning, network configuration, and cluster management. Port 9440 is the Nutanix default for Prism Central.\n\n**Why you might change it:**\n1. Your organization uses non-standard ports for security policy compliance\n2. Prism Central is behind a reverse proxy or load balancer that uses a different port\n3. Network address translation (NAT) or port forwarding routes traffic to a different external port\n4. Multiple Prism Central instances on the same network with port separation\n\n**Important:** The port must match whatever is actually configured on your Prism Central instance. If you specify the wrong port, the installer will fail to connect with timeout or connection refused errors. The port must allow HTTPS/TLS traffic (Prism Central uses HTTPS by default, not plain HTTP). For most installations, leaving this field blank (using default 9440) is correct.\n\n**Example:** Leave blank for standard setups, or enter '443' if PC is behind a reverse proxy on standard HTTPS port, or '8443' if using a custom port."}
                >
                  <input
                    type="number"
                    value={localNutanixPort}
                    onChange={(e) => {
                      setLocalNutanixPort(e.target.value);
                      setNutanixPortTouched(true);
                    }}
                    onFocus={(e) => {
                      // Auto-select pre-populated default value on first focus
                      if (!nutanixPortTouched && localNutanixPort) {
                        e.target.select();
                      }
                    }}
                    onBlur={() => updateNutanix({ port: localNutanixPort || undefined })}
                    placeholder="9440"
                    style={{ maxWidth: 120 }}
                  />
                </FieldLabelWithInfo>
              </div>

              {/* Group B — Credentials */}
              <h4 className="platform-specifics-subsection">Credentials</h4>
              <p className="note subtle" style={{ marginTop: 0, marginBottom: 8 }}>Emitted only when &ldquo;Include credentials&rdquo; is checked at export.</p>
              <div className="field-grid" style={{ marginBottom: 16 }}>
                <FieldLabelWithInfo
                  label="Username"
                  hint={"Username for authenticating to Prism Central with administrative privileges. The OpenShift installer uses these credentials to provision VMs, configure networking, and manage cluster infrastructure via the Prism Central API.\n\n**Required permissions:** The user must have admin-level permissions in Prism Central, specifically:\n1. Ability to create and manage VMs (including power operations, configuration changes, disk management)\n2. Ability to create and configure virtual networks/VLANs\n3. Ability to allocate and manage storage (create volumes, attach disks)\n4. Read access to cluster configuration and resources\n\nTypically, the built-in 'admin' user has all required permissions. For production environments, you may want to create a dedicated service account with specific OpenShift-related permissions instead of using the default admin account (consult Nutanix documentation for role-based access control / RBAC setup).\n\n**Authentication methods:** Prism Central supports local users (managed in Prism Central itself) and directory-integrated users (Active Directory, LDAP). Either can be used as long as the user has the required permissions. The username format depends on your authentication source - local users are typically simple usernames like 'admin' or 'openshift-svc', while directory users might be formatted like 'DOMAIN\\\\username' or 'user@domain.com'.\n\n**Important:** The credentials are stored in plain text in the install-config.yaml file unless you choose to exclude them at export. After installation, you can remove credentials from the config file if needed. Never store install-config.yaml with credentials in version control or shared storage.\n\n**Example:** 'admin' for local admin user, or 'openshift-installer@corp.example.com' for a dedicated directory service account."}
                  className="field-medium"
                >
                  <input
                    value={localNutanixUsername}
                    onChange={(e) => setLocalNutanixUsername(e.target.value)}
                    onBlur={() => updateNutanix({ username: localNutanixUsername })}
                    placeholder="admin"
                    autoComplete="username"
                    data-form-type="other"
                    data-lpignore="true"
                  />
                </FieldLabelWithInfo>
                <FieldLabelWithInfo
                  label="Password"
                  hint={"Password for the Prism Central username specified above. This credential is used during OpenShift installation to authenticate API calls for provisioning VMs, configuring networks, and managing cluster infrastructure. The installer stores this password in plain text in the install-config.yaml file (unless you choose to exclude credentials at export time), so treat the install-config with appropriate security controls.\n\n**Important security notes:**\n1. DO NOT allow your browser to save this password - it will be embedded in plain text in the generated config file. Use your browser's password manager ignore features if prompted\n2. After installation completes, you can remove the credentials from install-config.yaml if you no longer need them (though some day-2 operations may require them)\n3. Store install-config.yaml securely - never commit it to version control or place it in shared/public storage with credentials included\n4. Consider using a dedicated service account with limited permissions instead of the main admin account for better security and auditability\n5. Rotate credentials periodically and update any stored install-config files accordingly\n\n**Credential inclusion:** When you export/generate the install-config, you'll have an option to include or exclude credentials. If excluded, you must provide credentials separately when running openshift-install (via prompts or environment variables). If included, the install-config is self-contained but more sensitive. For production deployments, many organizations use temporary credentials that are rotated or revoked after installation, or use secrets management tools (HashiCorp Vault, AWS Secrets Manager) instead of plain text storage."}
                  className="field-medium"
                >
                  <div className="password-input-with-toggle">
                    <input
                      type={showNutanixPassword ? "text" : "password"}
                      autoComplete="new-password"
                      data-form-type="other"
                      data-lpignore="true"
                      autoCorrect="off"
                      autoCapitalize="off"
                      spellCheck={false}
                      value={localNutanixPassword}
                      onChange={(e) => setLocalNutanixPassword(e.target.value)}
                      onBlur={() => updateNutanix({ password: localNutanixPassword })}
                      placeholder="••••••••"
                    />
                    <button
                      type="button"
                      className="ghost password-toggle-btn"
                      onClick={() => setShowNutanixPassword((s) => !s)}
                      aria-label={showNutanixPassword ? "Hide password" : "Show password"}
                    >
                      {showNutanixPassword ? "Hide" : "Show"}
                    </button>
                  </div>
                </FieldLabelWithInfo>
              </div>

              {/* Group C — Infrastructure */}
              <h4 className="platform-specifics-subsection">Infrastructure</h4>
              <div className="field-grid" style={{ marginBottom: 16 }}>
                <FieldLabelWithInfo
                  label="Subnet UUID(s)"
                  hint={hints.nutanixSubnetUUID}
                  required={metaNutanixSubnet?.required || isRequiredInstall("platform.nutanix.subnet")}
                >
                  <input
                    value={localNutanixSubnet}
                    onChange={(e) => setLocalNutanixSubnet(e.target.value)}
                    onBlur={() => updateNutanix({ subnet: localNutanixSubnet })}
                    placeholder="subnet-uuid or uuid1,uuid2"
                  />
                </FieldLabelWithInfo>
                <FieldLabelWithInfo
                  label="Prism Element cluster name (optional)"
                  hint={"Name of the Nutanix Prism Element (PE) cluster where OpenShift virtual machines will be deployed. Leave blank to let the installer choose automatically (most common).\n\n**What is this:** Nutanix uses a two-tier management model - Prism Central (PC) manages multiple Prism Element clusters. Each PE cluster is a group of Nutanix nodes (hyperconverged servers) that form a storage/compute pool. This field specifies which PE cluster hosts your OpenShift VMs.\n\n**Why specify one:** Set a cluster name when you have multiple PE clusters managed by your Prism Central and want to pin OpenShift to a specific cluster (e.g., for capacity isolation, SLA tiers, or licensing/billing separation). If left blank, the installer selects a PE cluster automatically based on available resources.\n\n**Important:** This field expects the CLUSTER NAME (human-readable string like 'Production-Cluster-01'), NOT the cluster UUID. You can find cluster names in Prism Central → Compute & Storage → Clusters. The cluster must be registered with the Prism Central endpoint you specified above, and must have sufficient resources (CPU, memory, storage) for your control plane and worker node requirements. The cluster must also be running compatible Nutanix AOS/AHV versions (consult OpenShift documentation for version compatibility matrix).\n\n**Example:** 'Production-Cluster-01' or 'NX-3060-Cluster'. Most single-cluster Nutanix deployments leave this blank."}
                >
                  <input
                    value={localNutanixCluster}
                    onChange={(e) => setLocalNutanixCluster(e.target.value)}
                    onBlur={() => updateNutanix({ cluster: localNutanixCluster })}
                    placeholder="my-nutanix-cluster"
                  />
                </FieldLabelWithInfo>
                <FieldLabelWithInfo
                  label="Storage container (optional)"
                  hint={hints.nutanixStorageContainer}
                >
                  <input
                    value={localNutanixStorageContainer}
                    onChange={(e) => setLocalNutanixStorageContainer(e.target.value)}
                    onBlur={() => updateNutanix({ storageContainer: localNutanixStorageContainer })}
                    placeholder="default-container"
                  />
                </FieldLabelWithInfo>
              </div>

              {/* Group D — Cluster topology */}
              <h4 className="platform-specifics-subsection">Cluster topology</h4>
              <p className="note subtle" style={{ marginTop: 0, marginBottom: 10 }}>
                Nutanix IPI has no host inventory in this app. Select a topology to set control plane and worker counts.
              </p>
              <div className="grid" style={{ marginBottom: 12 }}>
                {[
                  { value: "sno", label: "Single Node (SNO)", sub: "1 CP · 0 workers" },
                  { value: "compact", label: "Compact three-node", sub: "3 CP · 0 workers" },
                  { value: "ha", label: "High Availability", sub: "3 CP · N workers" }
                ].map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    className={`select-card ${(platformConfig.nutanixTopology || "ha") === opt.value ? "selected" : ""}`}
                    aria-pressed={(platformConfig.nutanixTopology || "ha") === opt.value}
                    onClick={() => updatePlatformConfig({ nutanixTopology: opt.value })}
                  >
                    <div className="card-title">{opt.label}</div>
                    <div className="card-sub">{opt.sub}</div>
                    <span className="select-card-check" aria-hidden="true">✓ Selected</span>
                  </button>
                ))}
              </div>
              {(platformConfig.nutanixTopology || "ha") === "ha" && (
                <div className="field-grid" style={{ marginBottom: 16 }}>
                  <FieldLabelWithInfo
                    label="Worker count"
                    hint={hints.nutanixWorkerCount}
                  >
                    <input
                      type="number"
                      min={2}
                      max={100}
                      value={platformConfig.computeReplicas ?? 3}
                      onChange={(e) => {
                        const v = e.target.value === "" ? undefined : Number(e.target.value);
                        updatePlatformConfig({ computeReplicas: v });
                      }}
                      style={{ maxWidth: 120 }}
                    />
                  </FieldLabelWithInfo>
                </div>
              )}

              {/* Group E — Access */}
              <h4 className="platform-specifics-subsection">Access</h4>
              <div className="field-grid">
                <FieldLabelWithInfo
                  label="Credentials mode"
                  hint={hints.nutanixCredentialsMode}
                  style={{ maxWidth: "280px" }}
                >
                  <input readOnly value="Manual" aria-label="Credentials mode (Manual, required for Nutanix IPI)" />
                </FieldLabelWithInfo>
                <FieldLabelWithInfo
                  label="Publish"
                  hint={hints.nutanixPublish}
                  style={{ maxWidth: "320px" }}
                >
                  <input readOnly value="External (required for Nutanix IPI)" aria-label="Publish (External, required for Nutanix IPI)" />
                </FieldLabelWithInfo>
              </div>

              <h4 className="platform-specifics-subsection">Default machine platform (optional)</h4>
              <p className="note subtle" style={{ marginTop: 0, marginBottom: 8 }}>
                Default platform-specific configuration applied to all machine pools unless overridden.
              </p>
              <div className="field-grid">
                <FieldLabelWithInfo
                  label="Default boot type (optional)"
                  hint={hints.nutanixDefaultBootType}
                >
                  <select
                    value={platformConfig.nutanix?.defaultMachinePlatformBootType || ""}
                    onChange={(e) => updateNutanix({ defaultMachinePlatformBootType: e.target.value || undefined })}
                    style={{ maxWidth: "200px" }}
                  >
                    <option value="">Not set (default: Legacy)</option>
                    <option value="Legacy">Legacy</option>
                    <option value="UEFI">UEFI</option>
                    <option value="SecureBoot">SecureBoot</option>
                  </select>
                </FieldLabelWithInfo>
              </div>
            </div>
          </section>
        )}

        {showVsphereIpiSection && (
          <section className="card">
            <div className="card-header">
              <h3 className="card-title">
                vSphere{" "}
                {scenarioId === "vsphere-upi" ? "UPI" : scenarioId === "vsphere-agent" ? "Agent-based" : "IPI"}
              </h3>
              <div className="card-subtitle">
                {scenarioId === "vsphere-agent"
                  ? "vCenter placement for Agent-based installs (you provide VMs; install-config uses platform.vsphere with apiVIPs/ingressVIPs from Networking). IPI-only items (RHCOS template URL, topology.template, optional machine pool sizing) are hidden."
                  : "vCenter credentials, placement, and storage for vSphere (installer-provisioned or user-provisioned)."}
              </div>
            </div>
            <div className="card-body">
              <h4 className="platform-specifics-subsection">Credentials</h4>
              <div className="field-grid" style={{ marginTop: 8, marginBottom: 20 }}>
                <FieldLabelWithInfo
                  label="vCenter username (optional)"
                  hint={hints.vsphereVcenterUsername}
                >
                  <input
                    value={localVsphereUsername}
                    onChange={(e) => setLocalVsphereUsername(e.target.value)}
                    onBlur={() => updatePlatformConfig({ vsphere: { ...platformConfig.vsphere, username: localVsphereUsername } })}
                    placeholder="administrator@vsphere.local"
                    autoComplete="username"
                    data-form-type="other"
                    data-lpignore="true"
                  />
                </FieldLabelWithInfo>
                <FieldLabelWithInfo
                  label="vCenter password (optional)"
                  hint={hints.vsphereVcenterPassword}
                >
                  <div className="password-input-with-toggle">
                    <input
                      type={showVspherePassword ? "text" : "password"}
                      autoComplete="new-password"
                      data-form-type="other"
                      data-lpignore="true"
                      autoCorrect="off"
                      autoCapitalize="off"
                      spellCheck={false}
                      value={localVspherePassword}
                      onChange={(e) => setLocalVspherePassword(e.target.value)}
                      onBlur={() => updatePlatformConfig({ vsphere: { ...platformConfig.vsphere, password: localVspherePassword } })}
                      placeholder="••••••••"
                      aria-label="vCenter password (optional)"
                    />
                    <button
                      type="button"
                      className="ghost password-toggle-btn"
                      onClick={() => setShowVspherePassword((s) => !s)}
                      aria-label={showVspherePassword ? "Hide password" : "Show password"}
                    >
                      <span aria-hidden>{showVspherePassword ? " " : "\u{1F441}"}</span>
                      {showVspherePassword ? "Hide" : "Show"}
                    </button>
                  </div>
                </FieldLabelWithInfo>
              </div>

              <h4 className="platform-specifics-subsection">Placement</h4>
              <p className="note subtle" style={{ marginTop: 0, marginBottom: 8 }}>
                Choose failure domains (recommended) or legacy single placement. Only the selected path is used in the generated install-config.
              </p>
              <div className="field-grid field-grid--no-paired-layout" style={{ marginTop: 8, marginBottom: 12 }}>
                <div style={{ gridColumn: "1 / -1" }}>
                  <label className="platform-specifics-radio-label">
                    <input
                      type="radio"
                      name="vsphere-placement-mode"
                      checked={(platformConfig.vsphere?.placementMode || "failureDomains") === "failureDomains"}
                      onChange={() => updatePlatformConfig({ vsphere: { ...platformConfig.vsphere, placementMode: "failureDomains" } })}
                      aria-label="Use failure domains (recommended)"
                    />
                    {" "}Use failure domains (recommended)
                  </label>
                  <label className="platform-specifics-radio-label">
                    <input
                      type="radio"
                      name="vsphere-placement-mode"
                      checked={platformConfig.vsphere?.placementMode === "legacy"}
                      onChange={() => updatePlatformConfig({ vsphere: { ...platformConfig.vsphere, placementMode: "legacy" } })}
                      aria-label="Use legacy single placement (deprecated)"
                    />
                    {" "}Use legacy single placement (deprecated)
                  </label>
                </div>
              </div>

              {(platformConfig.vsphere?.placementMode || "failureDomains") === "legacy" && (
                <CollapsibleSection
                  title="Legacy Single-Zone Placement Fields"
                  subtitle="⚠️ Deprecated in OpenShift 4.13+ • Use failure domains for multi-zone high availability"
                  defaultCollapsed={false}
                  style={{ marginTop: 8, marginBottom: 16 }}
                >
                  <div className="note warning" style={{ marginBottom: 16 }}>
                    <strong>⚠️ Deprecated Configuration Path</strong>
                    <p style={{ marginTop: 4, marginBottom: 0 }}>
                      These fields use the <strong>legacy single-zone placement mode</strong>, deprecated since OpenShift 4.13.
                      For production deployments, use <strong>Failure Domains</strong> (recommended path) which provides multi-zone high availability,
                      better resource distribution, and improved resilience. Legacy fields remain functional for backward compatibility but will be removed in a future OpenShift release.
                    </p>
                  </div>
                  <div className="field-grid">
                  <div className="field-control-stack">
                  <FieldLabelWithInfo
                    label="vCenter server"
                    hint={hints.vsphereVcenterServer}
                    required={true}
                  >
                    <input
                      value={localVsphereVcenter}
                      onChange={(e) => setLocalVsphereVcenter(e.target.value)}
                      onBlur={() => { markTouched("vsphereVcenter"); updatePlatformConfig({ vsphere: { ...platformConfig.vsphere, vcenter: localVsphereVcenter } }); }}
                      placeholder="vcenter.example.com"
                      className={fieldErrorVisible("vsphereVcenter") ? "input-error" : ""}
                      aria-invalid={fieldErrorVisible("vsphereVcenter") ? "true" : undefined}
                      aria-describedby={fieldErrorVisible("vsphereVcenter") ? "error-vsphereVcenter" : undefined}
                    />
                  </FieldLabelWithInfo>
                  <div className="field-control-support">
                    {fieldErrorVisible("vsphereVcenter") && <span id="error-vsphereVcenter" className="field-error">{fieldErrors.vsphereVcenter}</span>}
                  </div>
                  </div>
                  <div className="field-control-stack">
                  <FieldLabelWithInfo
                    label="Datacenter (⚠️ Deprecated)"
                    hint={hints.vsphereDatacenter}
                    required={true}
                  >
                    <input
                      value={localVsphereDatacenter}
                      onChange={(e) => setLocalVsphereDatacenter(e.target.value)}
                      onBlur={() => { markTouched("vsphereLegacyDatacenter"); updatePlatformConfig({ vsphere: { ...platformConfig.vsphere, datacenter: localVsphereDatacenter } }); }}
                      placeholder="Datacenter name"
                      className={fieldErrorVisible("vsphereLegacyDatacenter") ? "input-error" : ""}
                      aria-invalid={fieldErrorVisible("vsphereLegacyDatacenter") ? "true" : undefined}
                      aria-describedby={fieldErrorVisible("vsphereLegacyDatacenter") ? "error-vsphereLegacyDatacenter" : undefined}
                    />
                  </FieldLabelWithInfo>
                  <div className="field-control-support">
                    {fieldErrorVisible("vsphereLegacyDatacenter") && <span id="error-vsphereLegacyDatacenter" className="field-error">{fieldErrors.vsphereLegacyDatacenter}</span>}
                  </div>
                  </div>
                  <div className="field-control-stack">
                  <FieldLabelWithInfo
                    label="Default datastore (⚠️ Deprecated)"
                    hint={hints.vsphereDefaultDatastore}
                    required={metaVsphereDefaultDatastore?.required || isRequiredInstall("platform.vsphere.defaultDatastore")}
                  >
                    <input
                      value={localVsphereDefaultDatastore}
                      onChange={(e) => setLocalVsphereDefaultDatastore(e.target.value)}
                      onBlur={() => { markTouched("vsphereLegacyDatastore"); updatePlatformConfig({ vsphere: { ...platformConfig.vsphere, datastore: localVsphereDefaultDatastore } }); }}
                      placeholder="Datastore name"
                      className={fieldErrorVisible("vsphereLegacyDatastore") ? "input-error" : ""}
                      aria-invalid={fieldErrorVisible("vsphereLegacyDatastore") ? "true" : undefined}
                      aria-describedby={fieldErrorVisible("vsphereLegacyDatastore") ? "error-vsphereLegacyDatastore" : undefined}
                    />
                  </FieldLabelWithInfo>
                  <div className="field-control-support">
                    {fieldErrorVisible("vsphereLegacyDatastore") && <span id="error-vsphereLegacyDatastore" className="field-error">{fieldErrors.vsphereLegacyDatastore}</span>}
                  </div>
                  </div>
                  <div className="field-control-stack">
                  <FieldLabelWithInfo
                    label="Compute cluster (⚠️ Deprecated)"
                    hint={hints.vsphereComputeCluster}
                  >
                    <input
                      value={localVsphereCluster}
                      onChange={(e) => setLocalVsphereCluster(e.target.value)}
                      onBlur={() => { markTouched("vsphereLegacyCluster"); updatePlatformConfig({ vsphere: { ...platformConfig.vsphere, cluster: localVsphereCluster } }); }}
                      placeholder="e.g. Cluster1"
                      className={fieldErrorVisible("vsphereLegacyCluster") ? "input-error" : ""}
                      aria-invalid={fieldErrorVisible("vsphereLegacyCluster") ? "true" : undefined}
                      aria-describedby={fieldErrorVisible("vsphereLegacyCluster") ? "error-vsphereLegacyCluster" : undefined}
                    />
                  </FieldLabelWithInfo>
                  <div className="field-control-support">
                    {fieldErrorVisible("vsphereLegacyCluster") && <span id="error-vsphereLegacyCluster" className="field-error">{fieldErrors.vsphereLegacyCluster}</span>}
                  </div>
                  </div>
                  <div className="field-control-stack">
                  <FieldLabelWithInfo
                    label="VM network (⚠️ Deprecated)"
                    hint={hints.vsphereVmNetwork}
                  >
                    <input
                      value={platformConfig.vsphere?.network || ""}
                      onChange={(e) => updatePlatformConfig({ vsphere: { ...platformConfig.vsphere, network: e.target.value } })}
                      onBlur={() => markTouched("vsphereLegacyNetwork")}
                      placeholder="e.g. VM Network"
                      className={fieldErrorVisible("vsphereLegacyNetwork") ? "input-error" : ""}
                      aria-invalid={fieldErrorVisible("vsphereLegacyNetwork") ? "true" : undefined}
                      aria-describedby={fieldErrorVisible("vsphereLegacyNetwork") ? "error-vsphereLegacyNetwork" : undefined}
                    />
                  </FieldLabelWithInfo>
                  <div className="field-control-support">
                    {fieldErrorVisible("vsphereLegacyNetwork") && <span id="error-vsphereLegacyNetwork" className="field-error">{fieldErrors.vsphereLegacyNetwork}</span>}
                  </div>
                  </div>
                  </div>
                </CollapsibleSection>
              )}

              {showFailureDomainsSection && (platformConfig.vsphere?.placementMode || "failureDomains") === "failureDomains" && (
                <div style={{ marginBottom: 20 }}>
                  <h4 className="card-title" style={{ marginBottom: 4, fontSize: "1rem" }}>Failure domains</h4>
                  <p className="note subtle" style={{ marginTop: 0, marginBottom: 8 }}>
                    When failure-domain placement is selected, at least one failure domain is required. Add more for multi-zone placement. Only the selected placement model is emitted; legacy single-placement fields are ignored while failure domains are active.
                  </p>
                  <button type="button" className="ghost" onClick={addFailureDomain} style={{ marginBottom: 12 }}>Add failure domain</button>
                  {failureDomains.map((fd, index) => (
                    <div key={index} className="card" style={{ marginBottom: 16, padding: 16 }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
                        <strong>Failure domain {index + 1}</strong>
                        <button type="button" className="ghost" onClick={() => removeFailureDomain(index)} aria-label={`Remove failure domain ${index + 1}`}>Remove</button>
                      </div>
                      <div className="field-grid">
                        <FieldLabelWithInfo
                          label="Name"
                          hint={hints.vsphereName}
                        >
                          <input value={fd.name || ""} onChange={(e) => updateFailureDomain(index, { name: e.target.value })} placeholder="fd-0" />
                        </FieldLabelWithInfo>
                        <FieldLabelWithInfo
                          label="Region"
                          hint={hints.vsphereRegion}
                        >
                          <input value={fd.region || ""} onChange={(e) => updateFailureDomain(index, { region: e.target.value })} placeholder="datacenter" />
                        </FieldLabelWithInfo>
                        <FieldLabelWithInfo
                          label="Zone"
                          hint={hints.vsphereZone}
                        >
                          <input value={fd.zone || ""} onChange={(e) => updateFailureDomain(index, { zone: e.target.value })} placeholder="cluster-01" />
                        </FieldLabelWithInfo>
                        <div className="field-control-stack">
                        <FieldLabelWithInfo
                          label="Server (vCenter hostname, FQDN, or IP)"
                          hint={hints.vsphereServer}
                        >
                          <input value={fd.server || ""} onChange={(e) => updateFailureDomain(index, { server: e.target.value })} onBlur={() => markTouched("fd_" + index + "_server")} placeholder="vcenter.example.com" className={fieldErrorVisible("fd_" + index + "_server") ? "input-error" : ""} aria-invalid={fieldErrorVisible("fd_" + index + "_server") ? "true" : undefined} aria-describedby={fieldErrorVisible("fd_" + index + "_server") ? `error-fd-${index}-server` : undefined} />
                        </FieldLabelWithInfo>
                        <div className="field-control-support">
                          {fieldErrorVisible("fd_" + index + "_server") && <span id={`error-fd-${index}-server`} className="field-error">{fieldErrors["fd_" + index + "_server"]}</span>}
                        </div>
                        </div>
                        <FieldLabelWithInfo
                          label="Topology: Datacenter"
                          hint={hints.vsphereTopologyDatacenter}
                        >
                          <input value={fd.topology?.datacenter || ""} onChange={(e) => updateFailureDomainTopology(index, { datacenter: e.target.value })} placeholder="Datacenter1" />
                        </FieldLabelWithInfo>
                        <div className="field-control-stack">
                        <FieldLabelWithInfo
                          label="Topology: Compute cluster"
                          hint={hints.vsphereTopologyComputeCluster}
                        >
                          <input value={fd.topology?.computeCluster || ""} onChange={(e) => updateFailureDomainTopology(index, { computeCluster: e.target.value })} onBlur={() => markTouched("fd_" + index + "_computeCluster")} placeholder="/Datacenter1/host/Cluster1" className={fieldErrorVisible("fd_" + index + "_computeCluster") ? "input-error" : ""} aria-invalid={fieldErrorVisible("fd_" + index + "_computeCluster") ? "true" : undefined} aria-describedby={fieldErrorVisible("fd_" + index + "_computeCluster") ? `error-fd-${index}-computeCluster` : undefined} />
                        </FieldLabelWithInfo>
                        <div className="field-control-support">
                          {fieldErrorVisible("fd_" + index + "_computeCluster") && <span id={`error-fd-${index}-computeCluster`} className="field-error">{fieldErrors["fd_" + index + "_computeCluster"]}</span>}
                        </div>
                        </div>
                        <div className="field-control-stack">
                        <FieldLabelWithInfo
                          label="Topology: Datastore"
                          hint={hints.vsphereTopologyDatastore}
                        >
                          <input value={fd.topology?.datastore || ""} onChange={(e) => updateFailureDomainTopology(index, { datastore: e.target.value })} onBlur={() => markTouched("fd_" + index + "_datastore")} placeholder="/datacenter/datastore/ds1" className={fieldErrorVisible("fd_" + index + "_datastore") ? "input-error" : ""} aria-invalid={fieldErrorVisible("fd_" + index + "_datastore") ? "true" : undefined} aria-describedby={fieldErrorVisible("fd_" + index + "_datastore") ? `error-fd-${index}-datastore` : undefined} />
                        </FieldLabelWithInfo>
                        <div className="field-control-support">
                          {fieldErrorVisible("fd_" + index + "_datastore") && <span id={`error-fd-${index}-datastore`} className="field-error">{fieldErrors["fd_" + index + "_datastore"]}</span>}
                        </div>
                        </div>
                        <FieldLabelWithInfo
                          label="Topology: Networks (comma delimited)"
                          hint={hints.vsphereTopologyNetworks}
                        >
                          <CommaListInput
                            value={fd.topology?.networks}
                            onCommit={(networks) => updateFailureDomainTopology(index, { networks })}
                            placeholder="e.g. VM Network or VM Network, DPG-1"
                          />
                        </FieldLabelWithInfo>
                      </div>
                      <div style={{ marginTop: 12 }}>
                        <CollapsibleSection title="Advanced failure-domain options" defaultCollapsed={true}>
                          <div className="field-grid" style={{ marginTop: 4 }}>
                          {showFdTemplateField && (
                            <div className="field-control-stack">
                            <FieldLabelWithInfo
                              label="Topology: RHCOS template (optional)"
                              hint={hints.vsphereTopologyRHCOSTemplate}
                            >
                              <input
                                value={fd.topology?.template || ""}
                                onChange={(e) => updateFailureDomainTopology(index, { template: e.target.value })}
                                onBlur={() => markTouched("fd_" + index + "_template")}
                                placeholder="/datacenter/vm/rhcos-template"
                                disabled={Boolean(platformConfig.vsphere?.clusterOSImage && String(platformConfig.vsphere.clusterOSImage).trim() !== "")}
                                aria-describedby={fieldErrorVisible("fd_" + index + "_template") ? `error-fd-${index}-template` : (platformConfig.vsphere?.clusterOSImage && String(platformConfig.vsphere.clusterOSImage).trim() !== "" ? `fd-template-disabled-${index}` : undefined)}
                                className={fieldErrorVisible("fd_" + index + "_template") ? "input-error" : ""}
                                aria-invalid={fieldErrorVisible("fd_" + index + "_template") ? "true" : undefined}
                              />
                            </FieldLabelWithInfo>
                            <div className="field-control-support">
                              {fieldErrorVisible("fd_" + index + "_template") && <span id={`error-fd-${index}-template`} className="field-error" role="alert">{fieldErrors["fd_" + index + "_template"]}</span>}
                              {platformConfig.vsphere?.clusterOSImage && String(platformConfig.vsphere.clusterOSImage).trim() !== "" && (
                                <p className="note subtle" style={{ marginTop: 4 }} id={`fd-template-disabled-${index}`}>Disabled: clusterOSImage is set (choose one strategy only).</p>
                              )}
                            </div>
                            </div>
                          )}
                          <div className="field-control-stack">
                          <FieldLabelWithInfo
                            label="Topology: Folder (optional)"
                            hint={hints.vsphereTopologyFolder}
                          >
                            <input value={fd.topology?.folder || ""} onChange={(e) => updateFailureDomainTopology(index, { folder: e.target.value })} onBlur={() => markTouched("fd_" + index + "_folder")} placeholder="/datacenter/vm/folder" className={fieldErrorVisible("fd_" + index + "_folder") ? "input-error" : ""} aria-invalid={fieldErrorVisible("fd_" + index + "_folder") ? "true" : undefined} aria-describedby={fieldErrorVisible("fd_" + index + "_folder") ? `error-fd-${index}-folder` : undefined} />
                          </FieldLabelWithInfo>
                          <div className="field-control-support">
                            {fieldErrorVisible("fd_" + index + "_folder") && <span id={`error-fd-${index}-folder`} className="field-error">{fieldErrors["fd_" + index + "_folder"]}</span>}
                          </div>
                          </div>
                          <div className="field-control-stack">
                          <FieldLabelWithInfo
                            label="Topology: Resource pool (optional)"
                            hint={hints.vsphereTopologyResourcePool}
                          >
                            <input value={fd.topology?.resourcePool || ""} onChange={(e) => updateFailureDomainTopology(index, { resourcePool: e.target.value })} onBlur={() => markTouched("fd_" + index + "_resourcePool")} placeholder="/datacenter/host/cluster/Resources/pool" className={fieldErrorVisible("fd_" + index + "_resourcePool") ? "input-error" : ""} aria-invalid={fieldErrorVisible("fd_" + index + "_resourcePool") ? "true" : undefined} aria-describedby={fieldErrorVisible("fd_" + index + "_resourcePool") ? `error-fd-${index}-resourcePool` : undefined} />
                          </FieldLabelWithInfo>
                          <div className="field-control-support">
                            {fieldErrorVisible("fd_" + index + "_resourcePool") && <span id={`error-fd-${index}-resourcePool`} className="field-error">{fieldErrors["fd_" + index + "_resourcePool"]}</span>}
                          </div>
                          </div>
                        </div>
                      </CollapsibleSection>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* vSphere IPI API/Ingress VIPs are on the Networking step (shared section with scenario gating). */}

              <h4 className="platform-specifics-subsection">Storage</h4>
              <div className="field-grid field-grid-single" style={{ marginTop: 8, marginBottom: 20 }}>
                <FieldLabelWithInfo
                  label="Disk type (optional)"
                  hint={hints.vsphereDiskType}
                >
                  <select
                    className="platform-specifics-disk-type-select"
                    value={platformConfig.vsphere?.diskType || ""}
                    onChange={(e) => updatePlatformConfig({ vsphere: { ...platformConfig.vsphere, diskType: e.target.value || undefined } })}
                    aria-label="Disk provisioning method"
                  >
                    <option value="" disabled>Not set</option>
                    <option value="thin">thin</option>
                    <option value="thick">thick</option>
                    <option value="eagerZeroedThick">eagerZeroedThick</option>
                  </select>
                </FieldLabelWithInfo>
              </div>

              {scenarioId === "vsphere-ipi" && (platformConfig.vsphere?.placementMode || "failureDomains") === "failureDomains" && failureDomains.length >= 2 && (
                <>
                  <h4 className="platform-specifics-subsection">Zone placement (optional)</h4>
                  <p className="note subtle" style={{ marginTop: 0, marginBottom: 8 }}>
                    Zone names must match failure domain names. Only shown when you have 2 or more failure domains.
                  </p>
                  <div className="field-grid" style={{ marginTop: 8, marginBottom: 20 }}>
                    <FieldLabelWithInfo
                      label="Compute zones"
                      hint={hints.vsphereComputeZones}
                    >
                      <CommaListInput
                        value={platformConfig.vsphere?.computeZones}
                        onCommit={(computeZones) => updatePlatformConfig({ vsphere: { ...platformConfig.vsphere, computeZones } })}
                        placeholder="e.g. fd-0, fd-1"
                      />
                    </FieldLabelWithInfo>
                    <FieldLabelWithInfo
                      label="Control plane zones"
                      hint={hints.vsphereControlPlaneZones}
                    >
                      <CommaListInput
                        value={platformConfig.vsphere?.controlPlaneZones}
                        onCommit={(controlPlaneZones) => updatePlatformConfig({ vsphere: { ...platformConfig.vsphere, controlPlaneZones } })}
                        placeholder="e.g. fd-0, fd-1"
                      />
                    </FieldLabelWithInfo>
                  </div>
                </>
              )}

              {scenarioId === "vsphere-ipi" && (
                <>
                  <h4 className="platform-specifics-subsection">Machine counts</h4>
                  <p className="note subtle" style={{ marginTop: 0, marginBottom: 8 }}>
                    Control plane and worker node counts for vSphere IPI. vSphere IPI does not use host inventory; set counts here.
                  </p>
                  <div className="field-grid">
                    <FieldLabelWithInfo
                      label="Control plane replicas"
                      hint={hints.vsphereControlPlaneReplicas}
                      className="field-short"
                    >
                      <input
                        type="number"
                        min={1}
                        max={9}
                        value={platformConfig.controlPlaneReplicas ?? 3}
                        onChange={(e) => {
                          const v = e.target.value === "" ? undefined : Number(e.target.value);
                          updatePlatformConfig({ controlPlaneReplicas: v });
                        }}
                      />
                    </FieldLabelWithInfo>
                    <FieldLabelWithInfo
                      label="Compute (worker) replicas"
                      hint={hints.vsphereComputeReplicas}
                      className="field-short"
                    >
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={platformConfig.computeReplicas ?? 3}
                        onChange={(e) => {
                          const v = e.target.value === "" ? undefined : Number(e.target.value);
                          updatePlatformConfig({ computeReplicas: v });
                        }}
                      />
                    </FieldLabelWithInfo>
                  </div>
                </>
              )}

              {(scenarioId === "vsphere-ipi" || scenarioId === "vsphere-upi") && (
                <CollapsibleSection title="Machine pool (advanced)" defaultCollapsed={true} style={{ marginBottom: 20 }}>
                  {scenarioId === "vsphere-ipi" && (
                    <p className="note subtle" style={{ marginTop: 0, marginBottom: 8 }}>
                      Choose one RHCOS image strategy: clusterOSImage URL or topology.template per failure domain. Do not set both.
                    </p>
                  )}
                  <div className="field-grid" style={{ marginTop: 8, marginBottom: 12 }}>
                    <FieldLabelWithInfo
                      label="clusterOSImage (optional)"
                      hint={scenarioId === "vsphere-ipi"
                        ? `HTTP/HTTPS URL to a custom RHCOS (Red Hat CoreOS) OVA image for cluster nodes. Leave blank to use the default RHCOS image for your OpenShift version.

**What is this:**
URL pointing to a Red Hat CoreOS OVA file that the installer will download and import into vSphere as a template, then clone to create cluster VMs.

**When to use:**
• Disconnected/airgap installations where you've hosted RHCOS images on an internal web server
• Custom RHCOS images with site-specific modifications
• Testing specific RHCOS versions
• When you cannot use per-failure-domain template paths

**Image Strategy - Choose ONE:**
⚠️ Use EITHER clusterOSImage (this field) OR Topology: RHCOS template per failure domain. Do NOT set both.
• clusterOSImage: Single URL for the entire cluster
• topology.template: Per-failure-domain template paths in vSphere inventory

**Requirements:**
1. URL must be reachable from where you run openshift-install
2. Must be HTTPS or HTTP (HTTPS recommended for security)
3. Image must match your selected OpenShift release version exactly
4. Format must be OVA (Open Virtualization Archive)

**Example:**
https://mirror.example.com/rhcos-4.14.0-x86_64-vmware.ova
http://192.168.1.100/images/rhcos-vmware.ova`
                        : `HTTP/HTTPS URL to a custom RHCOS (Red Hat CoreOS) OVA image for cluster nodes. Leave blank to use the default RHCOS image for your OpenShift version.

**What is this:**
URL pointing to a Red Hat CoreOS OVA file that the installer will download and import into vSphere as a template, then clone to create cluster VMs.

**When to use:**
• Disconnected/airgap installations where you've hosted RHCOS images on an internal web server
• Custom RHCOS images with site-specific modifications
• Testing specific RHCOS versions

**Applies to:**
Both IPI and UPI (see §9.1.6: Optional VMware vSphere machine pool configuration parameters)

**Requirements:**
1. URL must be reachable from where you run openshift-install
2. Must be HTTPS or HTTP (HTTPS recommended for security)
3. Image must match your selected OpenShift release version exactly
4. Format must be OVA (Open Virtualization Archive)

**Example:**
https://mirror.example.com/rhcos-4.14.0-x86_64-vmware.ova
http://192.168.1.100/images/rhcos-vmware.ova`
                      }
                    >
                      <input
                        value={platformConfig.vsphere?.clusterOSImage || ""}
                        onChange={(e) => updatePlatformConfig({ vsphere: { ...platformConfig.vsphere, clusterOSImage: e.target.value } })}
                        placeholder="https://mirror.example.com/rhcos.ova"
                        disabled={showFdTemplateField && failureDomains.some((fd) => fd.topology?.template && String(fd.topology.template).trim() !== "")}
                        aria-describedby={showFdTemplateField && failureDomains.some((fd) => fd.topology?.template && String(fd.topology.template).trim() !== "") ? "cluster-os-image-disabled-note" : undefined}
                      />
                    </FieldLabelWithInfo>
                  </div>
                  {showFdTemplateField && failureDomains.some((fd) => fd.topology?.template && String(fd.topology.template).trim() !== "") && (
                    <p className="note subtle" style={{ marginBottom: 8 }} id="cluster-os-image-disabled-note">Disabled: a failure domain has Topology: RHCOS template set (choose one strategy only).</p>
                  )}
                  <div className="field-grid">
                    <FieldLabelWithInfo
                      label="osDisk.diskSizeGB (optional)"
                      hint={hints.vsphereOsdiskDiskSizeGB}
                    >
                      <input
                        type="number"
                        min={1}
                        value={platformConfig.vsphere?.osDiskDiskSizeGB ?? ""}
                        onChange={(e) => updatePlatformConfig({ vsphere: { ...platformConfig.vsphere, osDiskDiskSizeGB: e.target.value === "" ? undefined : Number(e.target.value) } })}
                        placeholder="Leave empty for default"
                      />
                    </FieldLabelWithInfo>
                    <FieldLabelWithInfo
                      label="cpus (optional)"
                      hint={hints.vsphereCpus}
                    >
                      <input
                        type="number"
                        min={1}
                        value={platformConfig.vsphere?.cpus ?? ""}
                        onChange={(e) => updatePlatformConfig({ vsphere: { ...platformConfig.vsphere, cpus: e.target.value === "" ? undefined : Number(e.target.value) } })}
                        placeholder="Leave empty for default"
                      />
                    </FieldLabelWithInfo>
                    <FieldLabelWithInfo
                      label="coresPerSocket (optional)"
                      hint={hints.vsphereCorespersocket}
                    >
                      <input
                        type="number"
                        min={1}
                        value={platformConfig.vsphere?.coresPerSocket ?? ""}
                        onChange={(e) => updatePlatformConfig({ vsphere: { ...platformConfig.vsphere, coresPerSocket: e.target.value === "" ? undefined : Number(e.target.value) } })}
                        placeholder="Leave empty for default"
                      />
                    </FieldLabelWithInfo>
                    <FieldLabelWithInfo
                      label="memoryMB (optional)"
                      hint={hints.vsphereMemorymb}
                    >
                      <input
                        type="number"
                        min={1}
                        value={platformConfig.vsphere?.memoryMB ?? ""}
                        onChange={(e) => updatePlatformConfig({ vsphere: { ...platformConfig.vsphere, memoryMB: e.target.value === "" ? undefined : Number(e.target.value) } })}
                        placeholder="Leave empty for default"
                      />
                    </FieldLabelWithInfo>
                  </div>
                </CollapsibleSection>
              )}

              </div>
          </section>
        )}

        {showProvisioningNetworkSection && (() => {
          const provisioningMode = inventory.provisioningNetwork || (metaProvisioningNetwork?.default ?? "Managed");
          /* UI/generation parity (Tranche 7C.4A). A control may only be
             editable in a mode whose generated install-config will actually
             carry it, otherwise the user types a value that is silently
             dropped. These two gates mirror
             backend/src/generate.js exactly:
               provisioningDHCPRange       — Managed only (Red Hat: "only
                 applicable to a Managed provisioning network"; CBO clears it
                 for every non-Managed mode)
               provisioningNetworkInterface — not Disabled (Red Hat: "Omit the
                 provisioningInterface configuration setting if the
                 provisioning network is Disabled")
             Values stay in state across a mode change, so switching back
             restores what the user typed. */
          const showDhcpRange = provisioningMode === "Managed";
          const showProvisioningInterface = provisioningMode !== "Disabled";

          /* Provisioning-network address family.
             This is DELIBERATELY NOT the Networking step's IP Stack Mode. The
             bare-metal provisioning network is a separate network and the
             installer treats its family as independent: validateNoOverlapMachineCIDR
             compares the provisioning CIDR against a machine network only when
             the two are the same family, so a cross-family provisioning network
             passes. See shared/provisioningNetworkFamily.js for the evidence.
             An existing CIDR wins over the stored choice so an imported run
             shows the family it actually has. */
          /* An explicit stored choice wins over the CIDR's own family, so
             clearing the CIDR cannot snap the selector back. An imported run
             with no stored choice still opens on the family it actually has.
             See shared/provisioningNetworkFamily.js. */
          const provisioningFamily = selectedProvisioningFamily(inventory);
          const isV6Provisioning = provisioningFamily === "ipv6";
          const exampleProvisioning = isV6Provisioning
            ? {
                cidr: "fd2e:6f44:5dd8:c956::/64",
                dhcp: "fd2e:6f44:5dd8:c956::10,fd2e:6f44:5dd8:c956::100",
                ip: "fd2e:6f44:5dd8:c956::3",
                gateway: "fd2e:6f44:5dd8:c956::254"
              }
            : {
                cidr: "172.22.0.0/24",
                dhcp: "172.22.0.10,172.22.0.254",
                ip: "172.22.0.3",
                gateway: "172.22.0.254"
              };
          return (
            <section className="card">
              <div className="card-header">
                <h3 className="card-title">Bare metal IPI — Provisioning network</h3>
                <div className="card-subtitle">Provisioning network mode and options for installer-provisioned bare metal.</div>
              </div>
              <div className="card-body">
                <p className="note subtle">Configure how the provisioning network is used during installation. Hosts (BMC, boot MAC) are configured on the Hosts / Inventory step.</p>
                <div className="field-grid" style={{ marginTop: 12 }}>
                  <FieldLabelWithInfo
                    className="field-grid-span-full"
                    label="Provisioning network"
                    hint={hints.bareMetalProvisioningNetwork}
                    required={metaProvisioningNetwork?.required}
                  >
                    <select
                      className="control-enum"
                      value={provisioningMode}
                      onChange={(e) => updateInventory({ provisioningNetwork: e.target.value })}
                    >
                      <option value="Managed">Managed — installer runs DHCP/TFTP</option>
                      <option value="Unmanaged">Unmanaged — you provide DHCP</option>
                      <option value="Disabled">Disabled — virtual media / no provisioning net</option>
                    </select>
                  </FieldLabelWithInfo>

                  <div className="field-control-stack field-grid-span-full">
                    <FieldLabelWithInfo
                      label="Provisioning network IP family"
                      hint={hints.bareMetalProvisioningNetworkIPFamily}
                    >
                      <select
                        className="control-enum"
                        value={provisioningFamily}
                        /* Parks the outgoing family's values and restores the
                           incoming family's, so the fields are never left
                           holding addresses of the family you just left. */
                        onChange={(e) => {
                          const patch = switchProvisioningFamily(inventory, e.target.value);
                          if (patch) updateInventory(patch);
                        }}
                      >
                        <option value="ipv4">IPv4</option>
                        <option value="ipv6">IPv6</option>
                      </select>
                    </FieldLabelWithInfo>
                    <div className="field-control-support">
                      <div className="field-helper">
                        Separate from the Networking step's IP Stack Mode. Single family only — the
                        provisioning network cannot be dual-stack.
                      </div>
                    </div>
                  </div>
                  <div className="field-control-stack">
                  <FieldLabelWithInfo
                    label="Provisioning network CIDR (optional)"
                    /* One hint for every mode. The gold-standard text below
                       already carries a "When to set" section covering
                       Managed, Unmanaged and Disabled, so the previous
                       Disabled-only branch was both a downgrade — one line of
                       unstructured prose where every other field gives the
                       full template — and redundant with what it replaced. */
                    hint={"CIDR (Classless Inter-Domain Routing) notation for the provisioning network's IP address range. Defines the subnet where the OpenShift installer runs provisioning services and assigns temporary IPs to nodes during bootstrap.\n\n**What is this:**\nIPv4 or IPv6 network range in CIDR format (e.g., 172.22.0.0/24) that defines the provisioning network's address space. The installer uses this subnet for DHCP assignments, bootstrap services, and node imaging.\n\n**Format:**\nNetwork address / prefix length\n• IPv4 example: 172.22.0.0/24 (256 addresses)\n• IPv6 example: fd00::/64\n\n**When to set:**\n• **Managed mode:** Optional but recommended - defines the provisioning subnet for DHCP and services\n• **Unmanaged mode:** Optional - documents your existing provisioning network CIDR\n• **Disabled mode:** Omit, or set to bare-metal network CIDR if provisioning services run on that network\n\n**Default behavior:**\nIf omitted in Managed mode, installer may use a default range (consult OpenShift docs for version-specific defaults)\n\n**Sizing guidelines:**\n• /24 (256 addresses) - Standard for small-medium clusters (up to 50 nodes)\n• /23 (512 addresses) - Large clusters or future expansion\n• /25 (128 addresses) - Small clusters (under 20 nodes)\n\n**Requirements:**\n• Must not overlap with Machine network, Cluster network, or Service network CIDRs (from Networking tab)\n• Must be routable only on the provisioning network segment (isolated from production traffic)\n• Enough addresses for all nodes + bootstrap + DHCP overhead (nodes × 2 recommended)\n\n**Relationship to other fields:**\n• **provisioningDHCPRange:** DHCP range must be within this CIDR\n• **clusterProvisioningIP:** Provisioning services IP must be within this CIDR\n\n**Example:**\n172.22.0.0/24 (common choice for isolated provisioning network)"}
                  >
                    <input
                      className={fieldErrorVisible("provisioningNetworkCIDR") ? "input-error" : ""}
                      title={fieldErrorVisible("provisioningNetworkCIDR") ? fieldErrors.provisioningNetworkCIDR : ""}
                      value={localProvisioningNetworkCIDR}
                      onChange={(e) => setLocalProvisioningNetworkCIDR(e.target.value)}
                      onBlur={() => { markTouched("provisioningNetworkCIDR"); updateInventory({ provisioningNetworkCIDR: localProvisioningNetworkCIDR.trim() }); }}
                      placeholder={provisioningMode === "Disabled" ? "omit or bare-metal CIDR" : `e.g. ${exampleProvisioning.cidr}`}
                      aria-invalid={fieldErrorVisible("provisioningNetworkCIDR") ? "true" : undefined}
                      aria-describedby={fieldErrorVisible("provisioningNetworkCIDR") ? "error-provisioningNetworkCIDR" : undefined}
                    />
                  </FieldLabelWithInfo>
                  <div className="field-control-support">
                    {fieldErrorVisible("provisioningNetworkCIDR") && <span id="error-provisioningNetworkCIDR" className="field-error" role="alert">{fieldErrors.provisioningNetworkCIDR}</span>}
                  </div>
                  </div>
                  {showProvisioningInterface ? (
                  <FieldLabelWithInfo
                    label="Provisioning network interface (optional)"
                    hint={"Name of the network interface on the bootstrap/provisioning host that connects to the provisioning network. Identifies which NIC the installer binds provisioning services (DHCP, TFTP, HTTP) to.\n\n**What is this:**\nLinux network interface name (e.g., 'eth0', 'ens192', 'enp1s0') on the machine where you run openshift-install. The installer uses this interface to communicate with bare metal nodes during provisioning.\n\n**When to set:**\n• **Required when:** Bootstrap host has multiple network interfaces and you need to specify which one faces the provisioning network\n• **Optional when:** Single NIC system - installer auto-detects\n• **Not used when:** provisioningNetwork = 'Disabled'\n\n**How to find interface name:**\nOn the host where you'll run openshift-install:\n• Linux: `ip link show` or `ip addr show` (lists all interfaces)\n• Look for the interface connected to your provisioning VLAN/network\n\n**Common interface naming:**\n• **Predictable naming (systemd):** ens192, eno1, enp1s0\n• **Traditional naming:** eth0, eth1, eth2\n• **Bond interfaces:** bond0, bond1\n• **VLAN interfaces:** eth0.100, ens192.200\n\n**Requirements:**\n• Interface must be UP (enabled) before running openshift-install\n• Interface should have an IP address in the provisioning network CIDR\n• Interface must be physically connected to the same network segment as bare metal node BMCs and provisioning NICs\n\n**Relationship to provisioningMACAddress:**\nYou can specify interface by name (this field) OR by MAC address (provisioningMACAddress field) - either works, name is more human-readable\n\n**Example:**\neth1 (second NIC on traditional naming)\nens192 (typical VMware VM interface)\nenp2s0 (PCIe slot 2, port 0)"}
                  >
                    <input
                      value={localProvisioningNetworkInterface}
                      onChange={(e) => setLocalProvisioningNetworkInterface(e.target.value)}
                      onBlur={() => updateInventory({ provisioningNetworkInterface: localProvisioningNetworkInterface })}
                      placeholder="e.g. eth1"
                    />
                  </FieldLabelWithInfo>
                  ) : null}
                  {showDhcpRange ? (
                    <div className="field-control-stack">
                      <FieldLabelWithInfo
                        label="Provisioning DHCP range (optional)"
                        hint={hints.bareMetalProvisioningDHCPRange}
                      >
                        <input
                          className={fieldErrorVisible("provisioningDHCPRange") ? "input-error" : ""}
                          title={fieldErrorVisible("provisioningDHCPRange") ? fieldErrors.provisioningDHCPRange : ""}
                          value={localProvisioningDHCPRange}
                          onChange={(e) => setLocalProvisioningDHCPRange(e.target.value)}
                          onBlur={() => { markTouched("provisioningDHCPRange"); updateInventory({ provisioningDHCPRange: localProvisioningDHCPRange }); }}
                          placeholder={`e.g. ${exampleProvisioning.dhcp}`}
                          aria-invalid={fieldErrorVisible("provisioningDHCPRange") ? "true" : undefined}
                          aria-describedby={fieldErrorVisible("provisioningDHCPRange") ? "error-provisioningDHCPRange" : undefined}
                        />
                      </FieldLabelWithInfo>
                      <div className="field-control-support">
                        {fieldErrorVisible("provisioningDHCPRange") && <span id="error-provisioningDHCPRange" className="field-error" role="alert">{fieldErrors.provisioningDHCPRange}</span>}
                      </div>
                    </div>
                  ) : null}
                  <div className="field-control-stack">
                  <FieldLabelWithInfo
                    label="Cluster provisioning IP (optional)"
                    /* One hint for every mode — the text below has a
                       "Provisioning mode specifics" section that documents
                       Managed, Unmanaged and Disabled, including the two
                       bare-metal IPs the Disabled branch used to describe. */
                    hint={"IPv4 or IPv6 address assigned to the provisioning host's interface where OpenShift installer provisioning services (DHCP, TFTP, HTTP) listen. This is the IP nodes contact to fetch boot images and configuration during installation.\n\n**What is this:**\nStatic IP address on the provisioning network that the installer binds its services to. Bare metal nodes PXE boot and download images from this IP during the bootstrap process.\n\n**Default behavior:**\nIf omitted, the installer typically uses the **third IP** of the provisioning subnet (catalog default). For example, if provisioningNetworkCIDR is 172.22.0.0/24, default might be 172.22.0.3.\n\n**When to set explicitly:**\n• When you need a specific IP for firewall rules or DNS entries\n• When the third IP of the subnet is already in use\n• When integrating with existing provisioning infrastructure that expects a particular IP\n\n**Requirements:**\n• **Managed/Unmanaged modes:** Must be within provisioningNetworkCIDR\n• **Disabled mode:** Must be on the bare-metal network (Machine network CIDR)\n• Must NOT conflict with provisioningDHCPRange\n• Must be statically assigned (not in DHCP dynamic range)\n• Must be reachable from bare metal node BMCs and boot interfaces\n\n**Provisioning mode specifics:**\n\n**Managed:** \nInstaller runs DHCP/TFTP on this IP on the provisioning network. Nodes receive this IP via DHCP options as their boot server.\n\n**Unmanaged:**\nYou run DHCP elsewhere, but installer HTTP/image services still bind to this IP. Configure your DHCP server to point nodes to this IP for image downloads.\n\n**Disabled:**\nNo dedicated provisioning network - installer services run on the bare-metal network. This IP is one of two IPs needed on the bare-metal network for provisioning (the other for bootstrap services).\n\n**How nodes use this IP:**\n• PXE boot: Fetch kernel/initrd via TFTP from this IP\n• Image download: Pull RHCOS images via HTTP from this IP\n• Ignition config: Retrieve bootstrap configuration from this IP\n\n**Example:**\n172.22.0.10 (Managed mode, within 172.22.0.0/24)\n10.0.0.100 (Disabled mode, on bare-metal network 10.0.0.0/24)"}
                  >
                    <input
                      className={fieldErrorVisible("clusterProvisioningIP") ? "input-error" : ""}
                      title={fieldErrorVisible("clusterProvisioningIP") ? fieldErrors.clusterProvisioningIP : ""}
                      value={localClusterProvisioningIP}
                      onChange={(e) => setLocalClusterProvisioningIP(e.target.value)}
                      onBlur={() => { markTouched("clusterProvisioningIP"); updateInventory({ clusterProvisioningIP: localClusterProvisioningIP.trim() }); }}
                      placeholder={provisioningMode === "Disabled" ? "IP on bare-metal network" : `e.g. ${exampleProvisioning.ip}`}
                      aria-invalid={fieldErrorVisible("clusterProvisioningIP") ? "true" : undefined}
                      aria-describedby={fieldErrorVisible("clusterProvisioningIP") ? "error-clusterProvisioningIP" : undefined}
                    />
                  </FieldLabelWithInfo>
                  <div className="field-control-support">
                    {fieldErrorVisible("clusterProvisioningIP") && <span id="error-clusterProvisioningIP" className="field-error" role="alert">{fieldErrors.clusterProvisioningIP}</span>}
                  </div>
                  </div>
                  {showProvisioningNetworkGateway && provisioningMode === "Managed" ? (
                    <div className="field-control-stack">
                      <FieldLabelWithInfo
                        label="Provisioning network gateway (optional)"
                        hint={"Introduced in OpenShift " + fieldIntroducedIn("platform.baremetal.provisioningNetworkGateway", INSTALL_CONFIG) + `. Default gateway handed to bare-metal hosts over DHCP on the provisioning network, so they can route to external networks during inspection and provisioning.\n\n**When it applies:**\nOnly when provisioning network mode is **Managed** (installer-managed DHCP). openshift-install accepts the field with Unmanaged or Disabled but ignores it, so this tool omits it in those modes.\n\n**Format:**\nA single IPv4 or IPv6 address (not CIDR notation, not a range).\n\u2022 IPv4 example: 172.22.0.254\n\u2022 IPv6 example: fd00::fe\n\n**Valid values and relationships (Red Hat documented):**\n\u2022 Must be within the provisioning network CIDR\n\u2022 Must be OUTSIDE the provisioning DHCP range\n\u2022 Must not be the same address as the cluster provisioning IP\n\u2022 Must be the same IP family as the provisioning network CIDR\n\n**How it is used:**\nEmitted to \`platform.baremetal.provisioningNetworkGateway\` in install-config.yaml. The installer hands it to hosts as the default route in the DHCP lease it serves on the provisioning network.\n\n**Important:**\nVerify these relationships yourself. openshift-install rejects a malformed IP, but its own DHCP-range overlap check does not fire against the shipped binary \u2014 an overlapping gateway is accepted at validation time and then fails during provisioning. This tool checks the relationships for you.\n\n**Example:**\n172.22.0.254 (for CIDR 172.22.0.0/24 with DHCP range 172.22.0.10,172.22.0.100)\n\n**Availability:** Introduced in OpenShift ` + fieldIntroducedIn("platform.baremetal.provisioningNetworkGateway", INSTALL_CONFIG) + `. Not present on earlier supported targets, where this tool hides the field and omits the key. Source: Red Hat OpenShift installation documentation for the bare-metal install-config \`platform.baremetal\` schema.`}
                      >
                        <input
                          className={fieldErrorVisible("provisioningNetworkGateway") ? "input-error" : ""}
                          title={fieldErrorVisible("provisioningNetworkGateway") ? fieldErrors.provisioningNetworkGateway : ""}
                          value={localProvisioningNetworkGateway}
                          onChange={(e) => setLocalProvisioningNetworkGateway(e.target.value)}
                          onBlur={() => { markTouched("provisioningNetworkGateway"); updateInventory({ provisioningNetworkGateway: localProvisioningNetworkGateway.trim() }); }}
                          placeholder={`e.g. ${exampleProvisioning.gateway}`}
                          aria-invalid={fieldErrorVisible("provisioningNetworkGateway") ? "true" : undefined}
                          aria-describedby={fieldErrorVisible("provisioningNetworkGateway") ? "error-provisioningNetworkGateway" : undefined}
                        />
                      </FieldLabelWithInfo>
                      <div className="field-control-support">
                        {fieldErrorVisible("provisioningNetworkGateway") && <span id="error-provisioningNetworkGateway" className="field-error" role="alert">{fieldErrors.provisioningNetworkGateway}</span>}
                        {fieldAnnotation("platform.baremetal.provisioningNetworkGateway", INSTALL_CONFIG).isIntroduced && (
                          <div className="field-helper" data-version-annotation="introduced">New in OpenShift {selectedMinor}</div>
                        )}
                        <div className="field-helper">
                          Inside the provisioning CIDR, outside the DHCP range
                        </div>
                      </div>
                    </div>
                  ) : null}
                  <FieldLabelWithInfo
                    label="Provisioning MAC address (optional)"
                    hint={hints.bareMetalProvisioningMACAddress}
                  >
                    <input
                      value={localProvisioningMACAddress}
                      onChange={(e) => setLocalProvisioningMACAddress(formatMACAsYouType(e.target.value))}
                      onBlur={() => updateInventory({ provisioningMACAddress: localProvisioningMACAddress })}
                      placeholder="MAC where provisioning services run"
                    />
                  </FieldLabelWithInfo>
                </div>
                {provisioningMode === "Disabled" && (
                  /* Why fields remain here at all. "Disabled" turns off the
                     DEDICATED provisioning network, not provisioning itself:
                     the services still run and still need addressing, just on
                     the bare-metal network. Red Hat's own Table 3.10 says the
                     CIDR "must have a valid CIDR address even if the
                     provisioning network is Disabled", and requires two IPs on
                     the bare-metal network. The fields Red Hat tells you to
                     OMIT in this mode — the provisioning interface and the
                     DHCP range — are the ones actually hidden above. */
                  <p className="note subtle" style={{ marginTop: 12, marginBottom: 0 }}>
                    <strong>Disabled turns off the dedicated provisioning network, not provisioning itself.</strong>{" "}
                    The installer still runs provisioning services, so reserve two IPs on the bare-metal
                    network for them and make sure BMCs are reachable there. That is why a cluster
                    provisioning IP and a CIDR are still offered — Red Hat documents the CIDR as needing a
                    valid value even in this mode. The settings Red Hat tells you to omit when Disabled —
                    the provisioning interface and the DHCP range — are hidden automatically.
                  </p>
                )}

                <h4 className="platform-specifics-subsection">Advanced bare metal options (optional)</h4>
                <div className="field-grid" style={{ marginTop: 8 }}>
                  <FieldLabelWithInfo
                    label="Libvirt URI (optional)"
                    hint={hints.bareMetalLibvirtURI}
                  >
                    <input
                      value={inventory.libvirtURI || ""}
                      onChange={(e) => updateInventory({ libvirtURI: e.target.value || undefined })}
                      placeholder="qemu:///system (default)"
                      style={{ maxWidth: "400px" }}
                    />
                  </FieldLabelWithInfo>
                  <FieldLabelWithInfo
                    label="External bridge (optional)"
                    hint={hints.bareMetalExternalBridge}
                  >
                    <input
                      value={inventory.externalBridge || ""}
                      onChange={(e) => updateInventory({ externalBridge: e.target.value || undefined })}
                      placeholder="e.g. baremetal"
                      style={{ maxWidth: "250px" }}
                    />
                  </FieldLabelWithInfo>
                </div>
              </div>
            </section>
          );
        })()}

        {showBmcVerifyCA && (
          <section className="card">
            <div className="card-header">
              <h3 className="card-title">BMC CA Certificate</h3>
              <div className="card-subtitle">Optional CA certificate for BMC TLS verification. Introduced in OpenShift {fieldIntroducedIn("platform.baremetal.bmcVerifyCA", INSTALL_CONFIG)}.</div>
            </div>
            <div className="card-body">
              <div className="field-grid" style={{ marginTop: 4 }}>
                <div className="field-control-stack field-grid-span-full">
                <FieldLabelWithInfo
                  label="BMC verify CA certificate"
                  hint={"Introduced in OpenShift " + fieldIntroducedIn("platform.baremetal.bmcVerifyCA", INSTALL_CONFIG) + `. Optional PEM-encoded CA certificate or certificate bundle used by the OpenShift installer to verify BMC (Baseboard Management Controller) TLS certificates during bare metal provisioning.

**What this is:**
A CA certificate (or chain of certificates) in PEM format. When provided, the installer uses this to verify the TLS certificates presented by BMC endpoints (Redfish/IPMI over HTTPS). This is useful when BMCs use certificates signed by an internal or private CA.

**What the installer does with this value:**
When non-empty, the installer writes:
• TLS asset file: bmc-ca/verify_ca.crt
• ConfigMap: openshift-machine-api/bmc-verify-ca (data key: verify_ca.crt)

The baremetal operator and Ironic components use this ConfigMap to verify BMC connections.

**Format guidance (advisory):**
Content should contain at least one complete PEM certificate block:
\`\`\`
-----BEGIN CERTIFICATE-----
MIIDxTCCAq2g...
-----END CERTIFICATE-----
\`\`\`
Multiple certificates can be concatenated for a certificate chain. The upstream installer does not perform explicit PEM-format validation, but malformed content may cause BMC connection failures at runtime.

**When to use:**
• BMCs use TLS certificates signed by an internal/private CA
• Your environment requires verified BMC connections
• You want to avoid disableCertificateVerification on individual hosts

**When to leave empty:**
• BMCs use publicly-trusted certificates
• BMC certificate verification is handled per-host via disableCertificateVerification
• Not using TLS for BMC connections (e.g., redfish+http:// addresses)

Emitted to \`platform.baremetal.bmcVerifyCA\` in install-config.yaml.`}
                >
                  <textarea
                    rows={6}
                    value={localBmcVerifyCA}
                    onChange={(e) => setLocalBmcVerifyCA(e.target.value)}
                    onBlur={() => {
                      const result = validateBmcVerifyCA(localBmcVerifyCA.trim() ? localBmcVerifyCA : undefined);
                      if (!result.valid) {
                        setBmcVerifyCAError(result.error);
                        return;
                      }
                      setBmcVerifyCAError("");
                      updateInventory({ bmcVerifyCA: result.blank ? undefined : localBmcVerifyCA });
                    }}
                    placeholder={"-----BEGIN CERTIFICATE-----\nMIIDxTCCAq2g...\n-----END CERTIFICATE-----"}
                    aria-label="BMC verify CA certificate"
                    style={{ width: "100%", fontFamily: "monospace", fontSize: "0.85em" }}
                  />
                </FieldLabelWithInfo>
                <div className="field-control-support">
                  {bmcVerifyCAError && (
                    <div className="field-error" role="alert">{bmcVerifyCAError}</div>
                  )}
                  {fieldAnnotation("platform.baremetal.bmcVerifyCA", INSTALL_CONFIG).isIntroduced && (
                    <div className="field-helper" data-version-annotation="introduced">New in OpenShift {selectedMinor}</div>
                  )}
                  {!bmcVerifyCAError && bmcVerifyCAAdvisory && (
                    <p className="note warning" role="status">{bmcVerifyCAAdvisory}</p>
                  )}
                </div>
                </div>
              </div>
            </div>
          </section>
        )}

        {showAdvancedSection && (
          <CollapsibleSection
            title="Advanced"
            subtitle={`${showVsphereLegacyFolderResourcePool ? "vSphere folder/resource pool (legacy placement only), " : ""}${showBootArtifactsBaseURL ? "Agent boot artifacts, " : ""}Hyperthreading, capabilities, CPU partitioning, minimal ISO (catalog-driven).`}
            defaultCollapsed={true}
          >
                <div className="field-grid" style={{ marginTop: 12 }}>
                  {showVsphereLegacyFolderResourcePool && (
                    <>
                      <FieldLabelWithInfo label="vSphere folder (⚠️ Deprecated)" hint={hints.advancedVsphereFolder}>
                        <input
                          value={localVsphereFolder}
                          onChange={(e) => setLocalVsphereFolder(e.target.value)}
                          onBlur={() => updatePlatformConfig({ vsphere: { ...platformConfig.vsphere, folder: localVsphereFolder } })}
                          placeholder="VM folder path"
                        />
                      </FieldLabelWithInfo>
                      <FieldLabelWithInfo label="vSphere resource pool (optional, legacy)" hint={hints.advancedVsphereResourcePool}>
                        <input
                          value={localVsphereResourcePool}
                          onChange={(e) => setLocalVsphereResourcePool(e.target.value)}
                          onBlur={() => updatePlatformConfig({ vsphere: { ...platformConfig.vsphere, resourcePool: localVsphereResourcePool } })}
                          placeholder="Resource pool path"
                        />
                      </FieldLabelWithInfo>
                    </>
                  )}
                  {showBootArtifactsBaseURL && (
                    <FieldLabelWithInfo
                      label="Boot artifacts base URL"
                      hint={hints.advancedBootArtifactsBaseURL}
                      required={metaBootArtifacts?.required || isRequiredAgent("bootArtifactsBaseURL")}
                    >
                      <input
                        value={localBootArtifactsBaseURL}
                        onChange={(e) => setLocalBootArtifactsBaseURL(e.target.value)}
                        onBlur={() => updateInventory({ bootArtifactsBaseURL: localBootArtifactsBaseURL })}
                        placeholder="https://example.com/agent-artifacts or leave empty"
                      />
                    </FieldLabelWithInfo>
                  )}
                  {showComputeHyperthreading && (
                    <FieldLabelWithInfo
                      label="Compute hyperthreading (optional)"
                      hint={hints.advancedComputeHyperthreading}
                    >
                      <select
                        value={platformConfig.computeHyperthreading || ""}
                        onChange={(e) => updatePlatformConfig({ computeHyperthreading: e.target.value || undefined })}
                      >
                        <option value="" disabled>Not set</option>
                        {hyperthreadingOptions.map((opt) => (
                          <option key={opt} value={opt}>{opt}</option>
                        ))}
                      </select>
                    </FieldLabelWithInfo>
                  )}
                  {showControlPlaneHyperthreading && (
                    <FieldLabelWithInfo
                      label="Control plane hyperthreading (optional)"
                      hint={hints.advancedControlPlaneHyperthreading}
                    >
                      <select
                        value={platformConfig.controlPlaneHyperthreading || ""}
                        onChange={(e) => updatePlatformConfig({ controlPlaneHyperthreading: e.target.value || undefined })}
                      >
                        <option value="" disabled>Not set</option>
                        {hyperthreadingOptions.map((opt) => (
                          <option key={opt} value={opt}>{opt}</option>
                        ))}
                      </select>
                    </FieldLabelWithInfo>
                  )}
                  {showCapabilities && (
                    <>
                      {showBaselineCapabilitySet && (
                      <FieldLabelWithInfo
                        label="Baseline capability set (optional)"
                        hint={hints.advancedBaselineCapabilitySet}
                      >
                        <select
                          value={platformConfig.baselineCapabilitySet || (metaBaselineCapability?.default ?? "")}
                          onChange={(e) => updatePlatformConfig({ baselineCapabilitySet: e.target.value || undefined })}
                        >
                          <option value="" disabled>Not set</option>
                          {baselineCapabilityOptions.map((opt) => (
                            <option key={opt} value={opt}>{opt}</option>
                          ))}
                        </select>
                      </FieldLabelWithInfo>
                      )}
                      {showAdditionalEnabledCapabilities && (
                      <FieldLabelWithInfo
                        label="Additional enabled capabilities (optional, comma-separated)"
                        hint={hints.advancedAdditionalEnabledCapabilities}
                      >
                        <input
                          value={localAdditionalEnabledCapabilities}
                          onChange={(e) => setLocalAdditionalEnabledCapabilities(e.target.value)}
                          onBlur={() => {
                            const raw = localAdditionalEnabledCapabilities.trim();
                            const arr = raw ? raw.split(",").map((s) => s.trim()).filter(Boolean) : undefined;
                            updatePlatformConfig({ additionalEnabledCapabilities: arr });
                          }}
                          placeholder="e.g. baremetal, marketplace"
                        />
                      </FieldLabelWithInfo>
                      )}
                    </>
                  )}
                  {showCpuPartitioningMode && (
                    <FieldLabelWithInfo
                      label="CPU partitioning mode (optional)"
                      hint={hints.advancedCpuPartitioningMode}
                    >
                      <select
                        value={platformConfig.cpuPartitioningMode || (metaCpuPartitioningMode?.default ?? "None")}
                        onChange={(e) => updatePlatformConfig({ cpuPartitioningMode: e.target.value || undefined })}
                      >
                        <option value="" disabled>Not set</option>
                        {cpuPartitioningOptions.map((opt) => (
                          <option key={opt} value={opt}>{opt}</option>
                        ))}
                      </select>
                    </FieldLabelWithInfo>
                  )}
                  {showFeatureSet && (
                    <FieldLabelWithInfo
                      label="Feature set (optional)"
                      hint={hints.advancedFeatureSet}
                    >
                      <select
                        value={platformConfig.featureSet || ""}
                        onChange={(e) => updatePlatformConfig({ featureSet: e.target.value || undefined })}
                      >
                        <option value="">Not set</option>
                        {featureSetOptions.map((opt) => (
                          <option key={opt} value={opt}>{opt}</option>
                        ))}
                      </select>
                    </FieldLabelWithInfo>
                  )}
                  {showFeatureSet && showFeatureGates && platformConfig.featureSet === "CustomNoUpgrade" && (
                    <FieldLabelWithInfo
                      label="Feature gates (required when CustomNoUpgrade)"
                      hint={`Individual feature gate overrides when using CustomNoUpgrade feature set.

**What are feature gates:**
Feature gates are boolean flags that enable or disable specific OpenShift features at the cluster level. Gates control access to experimental, deprecated, or opt-in features not enabled by default.

**When needed:**
ONLY when featureSet is 'CustomNoUpgrade'. Specifies which gates to enable (true) or disable (false).

**Format:**
One per line in format: FeatureGateName=true or FeatureGateName=false

**How it's used:**
Written to install-config.yaml as array:
featureGates:
  - ExperimentalFeature=true
  - DeprecatedFeature=false

Controls cluster-wide feature availability at installation time.

**Important:**
⚠️ Clusters with custom feature gates CANNOT upgrade - requires clean reinstall to change OpenShift version
⚠️ Incorrect gate names are silently ignored - verify against OpenShift documentation
⚠️ Enabling experimental gates may cause instability
⚠️ This is ADVANCED configuration - only use if you understand specific gates needed

**Common feature gates:**
• **ExternalCloudProvider=true** - Use out-of-tree cloud provider (required for some platforms in 4.13+)
• **RotateKubeletServerCertificate=true** - Enable kubelet cert rotation
• **CSIMigration<Provider>=true** - Migrate volumes from in-tree to CSI drivers

**Example:**
ExternalCloudProvider=true
CSIMigrationAWS=true
TechPreviewFeature=false

**Reference:**
See OpenShift ` + selectedMinor + ` documentation for full list of available feature gates and their effects.`}
                      required={platformConfig.featureSet === "CustomNoUpgrade"}
                    >
                      <textarea
                        value={platformConfig.featureGates || ""}
                        onChange={(e) => updatePlatformConfig({ featureGates: e.target.value || undefined })}
                        placeholder="ExternalCloudProvider=true&#10;CSIMigrationAWS=true"
                        rows="4"
                        style={{ width: "100%", fontFamily: "monospace", fontSize: "0.9rem" }}
                      />
                    </FieldLabelWithInfo>
                  )}
                </div>
                {showMinimalISO && (
                  <div className="platform-specifics-advanced-option-row">
                    <OptionRow
                      title="Use minimal ISO"
                      description="No rootfs; pull from boot artifacts URL. Optional for agent-based install."
                      note={metaMinimalISO?.description ? undefined : undefined}
                    >
                      <Switch
                        checked={inventory.minimalISO === true}
                        onChange={(checked) => updateInventory({ minimalISO: checked })}
                        aria-label="Use minimal ISO"
                      />
                    </OptionRow>
                  </div>
                )}
          </CollapsibleSection>
        )}

        {/*
          This block renders only when a scenario contributes NO platform-specific
          section at all. It used to carry a `bare-metal-upi`-specific message
          ("Bare metal UPI: No installer-managed provisioning network or host
          list...") as one arm of a ternary. That arm was UNREACHABLE and was
          removed in v2.1 Tranche 8B.4.

          Proof: reaching this block requires `!showAdvancedSection`, and
          `showAdvancedSection` is true whenever the scenario's catalog exposes any
          of compute/controlPlane hyperthreading, capabilities, cpuPartitioningMode,
          featureSet, minimalISO, bootArtifactsBaseURL or the vSphere IPI section.
          The `bare-metal-upi` catalog declares six of those as `supported-ui`, with
          a minVersion at or below the version-awareness baseline and no maxVersion,
          in every currently supported minor — so `showAdvancedSection` is
          unconditionally true for that scenario throughout the supported range. The
          gating is catalog-driven, not state-driven, so no user input can turn it
          off.

          Behaviour is unchanged: for `bare-metal-upi` this block never rendered
          and still never renders; every scenario that does reach it already took
          the generic arm below.

          frontend/tests/platform-specifics-step.test.jsx holds the executing,
          per-minor guard against the arm being reintroduced.
        */}
        {scenarioId && !showBootArtifactsBaseURL && !showProvisioningNetworkSection && !showAdvancedSection && !showVsphereIpiSection && (
          <section className="card">
            <div className="card-body">
              <p className="note">No platform-specific options for this scenario yet.</p>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
