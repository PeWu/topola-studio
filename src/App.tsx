import { lazy, Suspense } from 'react';
import { DataLoaderPanel } from './components/DataLoaderPanel.js';
import { QuickSettingsBar } from './components/QuickSettingsBar.js';
import { SplitLayout } from './components/SplitLayout.js';
import { EmbedModeOverlay, StudioTopBar } from './components/StudioTopBar.js';
import { VisualizationPane } from './components/VisualizationPane.js';
import { MobileVisualizationBar, VisualizationRail } from './components/VisualizationRail.js';
import {
  StaticSourceErrorOverlay,
  WorkspaceLoadingOverlay,
  WorkspaceOverlays,
} from './components/WorkspaceOverlays.js';
import { CORS_PROXY_URL } from './hooks/useDatasetLoader.js';
import { createPaneRecord } from './hooks/usePanePool.js';
import { useWorkspaceController } from './hooks/useWorkspaceController.js';
import { DEFAULT_SLOT_PLUGINS } from './lib/layout.js';
import { pluginEntryKey } from './lib/registry.js';

const PluginCatalogModal = lazy(() =>
  import('./components/PluginCatalogModal.js').then((m) => ({ default: m.PluginCatalogModal })),
);
const VisualizationInfoModal = lazy(() =>
  import('./components/VisualizationInfoModal.js').then((m) => ({
    default: m.VisualizationInfoModal,
  })),
);
const SecurityGateModal = lazy(() =>
  import('./components/SecurityGateModal.js').then((m) => ({ default: m.SecurityGateModal })),
);
const RegistryConfirmModal = lazy(() =>
  import('./components/RegistryConfirmModal.js').then((m) => ({
    default: m.RegistryConfirmModal,
  })),
);
const SettingsDrawer = lazy(() =>
  import('./components/SettingsDrawer.js').then((m) => ({ default: m.SettingsDrawer })),
);

/** Root Topola Studio application shell coordinating datasets, multi-pane OAKS plugins, settings, and URL state. */
export function App() {
  const ws = useWorkspaceController();

  return (
    <div className="relative flex h-full w-full flex-col overflow-hidden bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {!ws.showDataLoader && <h1 className="sr-only">{ws.t('appTitle')}</h1>}
      <StudioTopBar
        embed={ws.embed}
        isStaticMode={ws.isStaticMode}
        hasData={ws.hasData}
        isMultiPane={ws.isMultiPane}
        sourceSpec={ws.sourceSpec}
        sourceLabel={ws.sourceInfo?.label ?? ws.t('sourceBtn')}
        usedCorsProxy={ws.sourceInfo?.usedCorsProxy}
        sourceLoading={ws.sourceLoading}
        recentDatasets={ws.recentDatasets}
        searchEngine={ws.singletons.searchEngine}
        dataSource={ws.dataSource}
        rootPersonId={ws.rootPersonId}
        layoutPreset={ws.layout.preset}
        maximized={Boolean(ws.layout.maximizedPaneId)}
        shareCopied={ws.shareCopied}
        focusedPaneId={ws.exportTargetPaneId}
        focusedSlotNumber={ws.exportTargetSlotNumber}
        focusedPaneTitle={ws.exportTargetTitle}
        focusedPaneReady={ws.exportTargetPane.paneState === 'ready'}
        focusedSupportedExports={ws.exportTargetPane.supportedExports}
        focusedExportingFormat={ws.exportTargetExportingFormat}
        onWikiTreeAuthHost={ws.onWikiTreeAuthHost}
        wtUser={ws.wtUser}
        wtAuthChecking={ws.wtAuthChecking}
        wtWatchlist={ws.wtWatchlist}
        wtWatchlistTotal={ws.wtWatchlistTotal}
        wtWatchlistLoading={ws.wtWatchlistLoading}
        wtWatchlistError={ws.wtWatchlistError}
        theme={ws.theme}
        approvals={ws.approvals}
        activeDevPane={ws.activeDevPane}
        customRegistryUrl={ws.pendingRegistryConfirmUrl ? null : ws.activeCustomRegistryUrl}
        embedCustomPluginOrigin={ws.activeEmbedCustomPluginOrigin}
        showWikiTreeProxyBanner={
          !ws.embed &&
          ws.hasData &&
          ws.sourceSpec.kind === 'wikitree' &&
          Boolean(ws.sourceInfo?.usedCorsProxy) &&
          !ws.dismissedWikiTreeProxyBanner
        }
        onDisconnectDevPane={ws.handleDisconnectDevPane}
        onResetRegistry={ws.handleResetRegistry}
        onBrandHomeClick={ws.handleBrandHomeClick}
        onSwitchSource={ws.handleSwitchSourceDirect}
        onOpenDataLoader={ws.handleOpenDataLoader}
        onSetRootPerson={ws.handleSetRootPerson}
        onInspectPerson={ws.handleInspectPerson}
        onSelectPreset={ws.handleSelectPreset}
        onShareLink={() => void ws.handleShareLink()}
        onExport={ws.handleExportPane}
        onWikiTreeLogin={ws.handleWikiTreeLogin}
        onWikiTreeLogout={ws.handleWikiTreeLogout}
        onRefreshWatchlist={ws.handleRefreshWatchlist}
        onLocaleChange={ws.handleLocaleChange}
        onThemeChange={ws.handleThemeChange}
        onOpenCatalog={ws.handleOpenCatalog}
        onRevokeApproval={ws.handleRevokeApproval}
        onClearApprovals={ws.handleClearApprovals}
        onDismissWikiTreeProxyBanner={ws.handleDismissWikiTreeProxyBanner}
        isLocalGramps={ws.isLocalGramps}
        grampsBridgeStatus={ws.grampsBridgeStatus}
        grampsSyncEnabled={ws.grampsSyncEnabled}
        selectedPersonId={ws.selectedPersonId}
        onToggleGrampsSync={ws.handleToggleGrampsSync}
        onEditInGramps={ws.handleEditInGramps}
      />

      {/* Mobile / Narrow Viewport 1-Click Visualization Bar (< md) */}
      {!ws.embed && ws.allPlugins.length > 0 && (
        <MobileVisualizationBar
          plugins={ws.allPlugins}
          activePluginKey={ws.focusedPane.pluginParam}
          activePaneSlots={ws.activePaneSlots}
          focusedSlotNumber={ws.focusedSlotNumber}
          effectiveTheme={ws.effectiveTheme}
          hasData={ws.hasData}
          isMultiPane={ws.isMultiPane}
          devModeActive={Boolean(ws.focusedPane.devModeUrl)}
          onSelectPlugin={ws.handleSelectRegistryPlugin}
          onShowPluginInfo={ws.handleShowPluginInfo}
          onOpenCatalog={ws.handleOpenCatalog}
        />
      )}

      {/* Unified Workspace: Left Visualization Rail + Center (Quick Config Bar + SplitLayout or DataLoaderPanel) + Settings Drawer */}
      <main className="relative flex min-h-0 flex-1 overflow-hidden">
        {!ws.embed && (
          <VisualizationRail
            plugins={ws.allPlugins}
            activePluginKey={ws.focusedPane.pluginParam}
            activePaneSlots={ws.activePaneSlots}
            focusedSlotNumber={ws.focusedSlotNumber}
            effectiveTheme={ws.effectiveTheme}
            hasData={ws.hasData}
            canOpenInSplit={ws.visiblePaneIds.length < 3}
            devModeActive={Boolean(ws.focusedPane.devModeUrl)}
            collapsed={ws.railCollapsed}
            onToggleCollapse={ws.handleToggleRail}
            onSelectPlugin={ws.handleSelectRegistryPlugin}
            onOpenInSplit={ws.handleOpenPluginInSplit}
            onShowPluginInfo={ws.handleShowPluginInfo}
            onOpenCatalog={ws.handleOpenCatalog}
            onRemoveCustomPlugin={ws.handleRemoveCustomPlugin}
          />
        )}

        {ws.embed && (
          <EmbedModeOverlay
            searchEngine={ws.singletons.searchEngine}
            dataSource={ws.dataSource}
            rootPersonId={ws.rootPersonId}
            focusedPaneId={ws.focusedPaneId}
            focusedPaneReady={ws.focusedPane.paneState === 'ready'}
            focusedSupportedExports={ws.focusedPane.supportedExports}
            focusedExportingFormat={ws.focusedExportingFormat}
            fullStudioHref={ws.fullStudioHref}
            onSelectPerson={ws.handleSetRootPerson}
            onExport={ws.handleExportPane}
          />
        )}

        {/* Center Column: Contextual Quick-Config Bar + SplitLayout / Data Loader */}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          {!ws.embed && ws.settingsTargetHasSettings && !ws.showDataLoader && (
            <QuickSettingsBar
              schema={ws.settingsTargetPane.settingsSchema}
              values={ws.settingsTargetPane.settings}
              drawerOpen={ws.settingsDrawerOpen}
              paneBadge={ws.settingsTargetPaneBadge}
              onChange={(next) => ws.handleSettingsChangeForPane(ws.settingsTargetPaneId, next)}
              onResetDefaults={() => ws.handleResetSettingsForPane(ws.settingsTargetPaneId)}
              onToggleDrawer={() => ws.setSettingsDrawerOpen((v) => !v)}
            />
          )}

          {/* Split Workspace (always mounted so pane container refs exist) + DataLoaderPanel when no data yet */}
          <div className="relative min-h-0 min-w-0 flex-1">
            <div
              className={
                ws.hideSplitWorkspace
                  ? 'pointer-events-none invisible h-full w-full'
                  : 'h-full w-full'
              }
              aria-hidden={ws.hideSplitWorkspace || undefined}
            >
              <SplitLayout
                layout={ws.layout}
                paneTitles={ws.paneTitles}
                onFocusPane={ws.focusPane}
                onClosePane={ws.hasData && !ws.embed ? ws.handleClosePane : undefined}
                onAddPane={ws.hasData && !ws.embed ? ws.handleAddPane : undefined}
                onResizeSplit={ws.handleResizeSplit}
                onResetSplit={ws.handleResetSplit}
                renderPane={(paneId, slotNumber, { isCompactTabs }) => {
                  const rec =
                    ws.panesById[paneId] ??
                    createPaneRecord(paneId, DEFAULT_SLOT_PLUGINS[slotNumber - 1] ?? 'topola-oaks');
                  return (
                    <VisualizationPane
                      paneId={paneId}
                      slotNumber={slotNumber}
                      showHeader={!ws.embed && ws.hasData && ws.isMultiPane && !isCompactTabs}
                      canClose={
                        !ws.embed && ws.hasData && ws.isMultiPane && !ws.layout.maximizedPaneId
                      }
                      isFocused={paneId === ws.focusedPaneId}
                      isMaximized={ws.layout.maximizedPaneId === paneId}
                      pluginParam={rec.pluginParam}
                      pluginTitle={ws.paneTitles[paneId]}
                      plugins={ws.allPlugins}
                      devModeUrl={rec.devModeUrl}
                      paneState={rec.paneState}
                      paneError={rec.paneError}
                      pendingManifestFetchUrl={rec.pendingManifestFetchUrl}
                      supportedExports={rec.supportedExports}
                      exportingFormat={ws.exportingByPane[paneId] ?? null}
                      onRegisterContainer={ws.registerPaneContainer}
                      onFocus={ws.focusPane}
                      onSelectPlugin={ws.handleSelectPanePlugin}
                      onOpenCatalog={ws.handleOpenCatalog}
                      onExport={ws.handleExportPane}
                      onToggleMaximize={ws.handleToggleMaximize}
                      onClose={ws.handleClosePane}
                      onReload={ws.handleReloadPane}
                      onConfirmManifestFetch={ws.handleConfirmManifestFetch}
                      onCancelManifestFetch={ws.handleCancelManifestFetch}
                    />
                  );
                }}
              />
            </div>

            {ws.showDataLoader && (
              <DataLoaderPanel
                recentDatasets={ws.recentDatasets}
                storedTrees={ws.storedTrees}
                corsProxyUrl={CORS_PROXY_URL}
                canRetryWithCorsProxy={Boolean(ws.corsRetrySpec)}
                onRetryWithCorsProxy={() => {
                  if (ws.corsRetrySpec) {
                    void ws.handleSwitchSource(ws.corsRetrySpec, { openLoaderOnError: false });
                  }
                }}
                canSignInWikiTree={ws.wtAuthPromptForError}
                wtUser={ws.wtUser}
                wtAuthChecking={ws.wtAuthChecking}
                wtWatchlist={ws.wtWatchlist}
                wtWatchlistTotal={ws.wtWatchlistTotal}
                wtWatchlistLoading={ws.wtWatchlistLoading}
                onWikiTreeLogin={ws.handleWikiTreeLogin}
                loading={ws.sourceLoading}
                error={ws.sourceError}
                initialUrlValue={
                  ws.sourceError && ws.failedSource?.kind === 'url'
                    ? ws.failedSource.url
                    : undefined
                }
                initialWikiTreeId={
                  ws.sourceError && ws.failedSource?.kind === 'wikitree'
                    ? ws.failedSource.wikitreeId
                    : undefined
                }
                onClearError={ws.clearSourceErrors}
                onUploadFile={(f, allowLinkedImages) =>
                  ws.handleUploadFile(f, { allowLinkedImages })
                }
                onSelectSource={(spec, allowLinkedImages) =>
                  void ws.handleSwitchSource(spec, { openLoaderOnError: false, allowLinkedImages })
                }
                onDeleteStoredTree={(id) =>
                  void ws.handleDeleteStoredTree(id, ws.handleBackToDataLoader)
                }
                onCancel={
                  ws.hasData
                    ? () => {
                        ws.setDataLoaderOpen(false);
                        ws.clearSourceErrors();
                      }
                    : undefined
                }
              />
            )}

            {ws.showStaticSourceError && ws.sourceError && (
              <StaticSourceErrorOverlay
                sourceError={ws.sourceError}
                sourceSpec={ws.sourceSpec}
                corsRetrySpec={ws.corsRetrySpec}
                onRetry={(spec) => void ws.handleSwitchSource(spec, { openLoaderOnError: false })}
              />
            )}

            {((ws.sourceLoading && (ws.hasData || ws.isStaticMode || ws.embed)) ||
              (ws.initialBooting && !ws.hasData)) && <WorkspaceLoadingOverlay />}
          </div>
        </div>

        {/* Settings / Customization Drawer */}
        {!ws.embed && ws.settingsTargetHasSettings && ws.settingsDrawerOpen && (
          <Suspense fallback={null}>
            <SettingsDrawer
              open={ws.settingsDrawerOpen}
              onClose={() => ws.setSettingsDrawerOpen(false)}
              schema={ws.settingsTargetPane.settingsSchema}
              values={ws.settingsTargetPane.settings}
              isMultiPane={ws.isMultiPane}
              paneBadge={ws.settingsTargetPaneBadge}
              onChange={(next) => ws.handleSettingsChangeForPane(ws.settingsTargetPaneId, next)}
              onResetDefaults={() => ws.handleResetSettingsForPane(ws.settingsTargetPaneId)}
            />
          </Suspense>
        )}
      </main>

      <WorkspaceOverlays
        draggingFile={ws.draggingFile}
        onDragLeaveBackdrop={ws.resetDrag}
        onDropFile={ws.handleDropFile}
        workspaceToastError={ws.workspaceToastError}
        onDismissToastError={() => ws.setWorkspaceToastError(null)}
        workspaceToastInfo={ws.workspaceToastInfo}
        onDismissToastInfo={() => ws.setWorkspaceToastInfo(null)}
        popupToast={ws.popupToast}
        onDismissPopupToast={() => ws.setPopupToast(null)}
      />

      {/* Modals (lazy-loaded on demand to keep initial bundle lean) */}
      <Suspense fallback={null}>
        {ws.catalogModalOpen && (
          <PluginCatalogModal
            open={ws.catalogModalOpen}
            onOpenChange={ws.handleCatalogOpenChange}
            plugins={ws.allPlugins}
            activePluginKey={ws.focusedPane.pluginParam}
            activePaneSlots={ws.activePaneSlots}
            focusedSlotNumber={ws.focusedSlotNumber}
            targetSlotNumber={ws.isMultiPane ? ws.focusedSlotNumber : null}
            effectiveTheme={ws.effectiveTheme}
            devModeUrl={ws.focusedPane.devModeUrl}
            canOpenInSplit={ws.hasData && ws.visiblePaneIds.length < 3}
            filter={ws.catalogFilter}
            onFilterChange={ws.setCatalogFilter}
            category={ws.catalogCategory}
            onCategoryChange={ws.setCatalogCategory}
            onSelectRegistryPlugin={
              ws.hasData
                ? (entry) => ws.handleSelectPanePlugin(ws.focusedPaneId, entry)
                : ws.handleSelectRegistryPlugin
            }
            onOpenInSplit={ws.handleOpenPluginInSplit}
            onShowPluginInfo={ws.handleShowPluginInfoFromCatalog}
            onRemoveCustomPlugin={ws.handleRemoveCustomPlugin}
            onLoadCustomManifest={ws.handleLoadCustomManifest}
            onConnectDevMode={(url) => void ws.handleConnectDevMode(url)}
            onDisconnectDevMode={() => {
              ws.handleCatalogOpenChange(false);
              ws.handleDisconnectDevPane(ws.focusedPaneId);
            }}
          />
        )}

        {ws.infoModalPlugin && (
          <VisualizationInfoModal
            plugin={ws.infoModalPlugin}
            open={Boolean(ws.infoModalPlugin)}
            onOpenChange={(open) => {
              if (!open) ws.handleCloseInfoModal();
            }}
            isActive={
              Boolean(ws.infoModalPlugin) &&
              !ws.focusedPane.devModeUrl &&
              pluginEntryKey(ws.infoModalPlugin) === ws.focusedPane.pluginParam
            }
            targetSlotNumber={ws.isMultiPane ? ws.focusedSlotNumber : null}
            effectiveTheme={ws.effectiveTheme}
            onUsePlugin={
              ws.hasData
                ? (entry) => ws.handleSelectPanePlugin(ws.focusedPaneId, entry)
                : ws.handleSelectRegistryPlugin
            }
            onBackToCatalog={ws.infoModalFromCatalog ? ws.handleBackToCatalog : undefined}
          />
        )}

        {ws.pendingRegistryConfirmUrl && (
          <RegistryConfirmModal
            registryUrl={ws.pendingRegistryConfirmUrl}
            onConfirm={ws.handleConfirmRegistryLoad}
            onCancel={ws.handleResetRegistry}
          />
        )}

        {ws.pendingGateCtx && (
          <SecurityGateModal
            pending={ws.pendingGateCtx.request}
            onApprove={ws.handleApproveGate}
            onCancel={ws.handleCancelGate}
          />
        )}
      </Suspense>
    </div>
  );
}
