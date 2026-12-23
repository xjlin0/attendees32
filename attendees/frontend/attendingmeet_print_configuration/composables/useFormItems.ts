/** The participation print form's fields. Built once: DevExtreme keeps the answers itself. */
import CustomStore from 'devextreme/data/custom_store';
import DataSource from 'devextreme/data/data_source';
import 'devextreme/ui/color_box';
import 'devextreme/ui/select_box';
import 'devextreme/ui/tag_box';
import 'devextreme/ui/text_area';
import { request } from '../../shared/http';
import { defaultReportDate } from '../printConfiguration';

export interface FormItemsOptions {
  meetsEndpointBySlug: string;
  divisionsEndpoint: string;
  userOrganizationFullName: string;
  selectAllDivisions: () => void;
  onReport: () => void;
  onEnvelopes: () => void;
}

export function useFormItems(options: FormItemsOptions): any[] {
  const meets = new DataSource({
    store: new CustomStore({
      key: 'slug',
      load: (loadOptions: any) => {
        const params: Record<string, any> = { take: 999, grouping: 'assembly_name', model: 'attendingmeet' };
        if (loadOptions.searchValue) {
          params.searchValue = loadOptions.searchValue;
          params.searchOperation = 'contains';
          params.searchExpr = 'display_name';
        }
        return request(options.meetsEndpointBySlug, { data: params }).then((result) => result.data);
      },
    }),
    key: 'slug',
  } as any);

  const divisions = new DataSource({
    store: new CustomStore({
      key: 'slug',
      loadMode: 'raw',
      load: () =>
        request(options.divisionsEndpoint).then((response) => {
          // Every division starts chosen; wait until the tag box has the options.
          setTimeout(options.selectAllDivisions);
          return response.data;
        }),
    }),
  });

  return [
    {
      dataField: 'meet',
      isRequired: true,
      validationRules: [{ type: 'required' }],
      label: { text: 'Select an activity(meet)' },
      editorType: 'dxSelectBox',
      editorOptions: {
        valueExpr: 'slug',
        displayExpr: 'display_name',
        searchEnabled: true,
        grouped: true,
        dataSource: meets,
      },
    },
    {
      dataField: 'divisions',
      editorType: 'dxTagBox',
      validationRules: [{ type: 'required' }],
      isRequired: true,
      label: { text: 'divisions selector' },
      editorOptions: {
        valueExpr: 'slug',
        displayExpr: 'display_name',
        placeholder: 'Select a value...',
        showClearButton: true,
        buttons: [
          'clear',
          {
            name: 'selectAll',
            stylingMode: 'outlined',
            location: 'after',
            options: {
              icon: 'fas fa-solid fa-check-double',
              type: 'default',
              elementAttr: { title: 'select all divisions' },
              onClick: options.selectAllDivisions,
            },
          },
        ],
        dataSource: divisions,
      },
    },
    {
      dataField: 'reportTitle',
      editorType: 'dxTextArea',
      helpText: '(Optional) Sender address line 1 on envelope, or the Title on reports. Enter for new lines.',
      label: { text: 'Text 1 in bigger font' },
      editorOptions: {
        height: 100,
        autoResizeEnabled: true,
        value: options.userOrganizationFullName || 'Sample title',
        showClearButton: true,
        buttons: ['clear'],
      },
    },
    {
      dataField: 'reportDate',
      editorType: 'dxTextArea',
      helpText: '(Optional) Sender address line 2 on envelope, or the date on reports. Enter for new lines.',
      label: { text: 'Text 2' },
      editorOptions: {
        height: 100,
        autoResizeEnabled: true,
        value: defaultReportDate(),
        showClearButton: true,
        buttons: ['clear'],
      },
    },
    {
      dataField: 'showPaused',
      helpText: 'show paused participations in reports',
      label: { text: 'Show paused participations?' },
      dataType: 'boolean',
      editorType: 'dxCheckBox',
    },
    {
      dataField: 'newLines',
      helpText: 'Number of new lines above the recipient label on envelopes only',
      label: { text: '# of new lines above recipient on envelope' },
      dataType: 'number',
      editorType: 'dxNumberBox',
      editorOptions: { value: 2, showSpinButtons: true, min: 0 },
    },
    {
      dataField: 'senderColor',
      helpText: 'Change the color of the sender address on envelopes only',
      label: { text: 'Color of the sender on envelopes' },
      editorType: 'dxColorBox',
      editorOptions: { value: '#0062AE' },
    },
    {
      dataField: 'senderInnerWidth',
      helpText: "The inner width of the sender address alters sender address horizontal position on envelopes only. It controls the width of the sender address. Smaller numbers make the sender's address more to the left. It should be smaller than outer width and bigger than 16rem.",
      label: { text: 'Inner width of the sender on envelopes' },
      editorOptions: { value: '17rem' },
    },
    {
      dataField: 'senderOuterWidth',
      helpText: "The outer width of the sender address alters recipient address horizontal position on envelopes only, it controls the left margin of the recipient address. it should be bigger than inner width. Smaller numbers make the recipient's address more to the left. Better to smaller than 29rem",
      label: { text: 'Outer width of the sender on envelopes' },
      editorOptions: { value: '19rem' },
    },
    {
      colCount: 12,
      itemType: 'group',
      items: [
        {
          itemType: 'button',
          name: 'report',
          horizontalAlignment: 'left',
          colSpan: 4,
          buttonOptions: {
            text: 'Generate report for print',
            hint: 'Generate attendingmeet report page for printing',
            type: 'default',
            icon: 'print',
            useSubmitBehavior: false,
            onClick: options.onReport,
          },
        },
        {
          itemType: 'button',
          name: 'envelopes',
          horizontalAlignment: 'left',
          colSpan: 4,
          buttonOptions: {
            text: 'Generate envelopes for print',
            hint: 'Generate attendingmeet envelopes for printing',
            type: 'success',
            icon: 'message',
            useSubmitBehavior: false,
            onClick: options.onEnvelopes,
          },
        },
      ],
    },
  ];
}
