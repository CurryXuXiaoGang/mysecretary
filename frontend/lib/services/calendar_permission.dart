import 'package:permission_handler/permission_handler.dart';

/// 同步要先读出、删掉本 App 写过的旧事件，所以读和写都要：iOS 是「完整访问」，安卓是读、写两项一起申请
const calendarPermission = Permission.calendarFullAccess;
